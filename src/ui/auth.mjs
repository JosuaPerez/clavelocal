// Access screen: user picker, create or unlock form and master key checks.
import { generatePassphrase, passphraseEntropyBits } from "../core/passphrase.mjs";
import { normalizeUsername } from "../core/profile.mjs";
import { MAX_PROFILES, profileKeys, loadProfiles, addProfile, removeProfile } from "../core/profiles.mjs";
import { openSession } from "../core/session.mjs";
import { assessMasterPassword } from "../core/strength.mjs";
import { VaultStore } from "../core/vault.mjs";
import { clearLastExport } from "./backup.mjs";
import { state, $, elements, getStoredVault, withStorageLock, ctx } from "./context.mjs";
import { showProfileDialog } from "./profiles.mjs";
import { updateForgotButton } from "./forgot.mjs";
import { selectProfile, activeProfileName, registerNewProfile, unlockUi } from "./session.mjs";

let authReadable = false;

function initials(name) {
  return Array.from(name).slice(0, 2).join("").toLocaleUpperCase("es");
}

// One native button per user; the list stays hidden until there is a choice to make.
function renderProfilePicker() {
  const picker = $("#profilePicker");
  let profiles = [];
  try { profiles = loadProfiles(localStorage).profiles; } catch { /* Without an index there is nothing to choose. */ }
  picker.replaceChildren(...profiles.map((profile) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "profile-choice";
    button.dataset.profileId = profile.id;
    button.setAttribute("aria-pressed", String(profile.id === state.profileId));
    const avatar = document.createElement("span");
    avatar.className = "profile-choice-initials";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = initials(profile.name);
    const label = document.createElement("span");
    label.className = "profile-choice-name";
    label.textContent = profile.name;
    button.append(avatar, label);
    return button;
  }));
  picker.hidden = state.adding || profiles.length < 2;
  const atLimit = profiles.length >= MAX_PROFILES;
  $("#addProfileButton").disabled = atLimit;
  $("#profileLimitNote").hidden = !atLimit;
  $("#cancelAddProfile").hidden = !state.adding;
}

export function chooseProfile(id) {
  if (id === state.profileId || !selectProfile(id)) return;
  resetAuthForm();
  elements.authError.textContent = "";
  configureAuth();
  elements.masterPassword.focus();
}

export function startAddProfile() {
  if (ctx.busy || state.adding) return;
  state.adding = true;
  resetAuthForm();
  elements.authError.textContent = "";
  configureAuth();
  $("#authUsername").focus();
}

export function cancelAddProfile() {
  if (ctx.busy || !state.adding) return;
  state.adding = false;
  resetAuthForm();
  elements.authError.textContent = "";
  configureAuth();
  elements.masterPassword.focus();
}

// Deleting is offered for the selected user whether or not its vault can be read.
function showDeleteButton(visible) {
  $("#deleteProfileButton").hidden = !visible || state.adding || state.demo || document.documentElement.dataset.mode === "demo";
}

export function configureAuth() {
  let exists, stored = null;
  renderProfilePicker();
  try { stored = state.adding ? null : getStoredVault(); exists = Boolean(stored); }
  catch {
    authReadable = false;
    updateForgotButton(null);
    // The identity shown must be the selected user's, never the previous one.
    const unreadableName = activeProfileName();
    $("#authUsernameGroup").hidden = true;
    $("#authUsername").required = false;
    elements.confirmGroup.classList.add("hidden");
    elements.confirmPassword.required = false;
    $("#addProfileButton").hidden = true;
    showDeleteButton(true);
    $("#profileAvatar").hidden = !unreadableName;
    $("#profileAvatar").textContent = unreadableName ? initials(unreadableName) : "";
    $("#authLockIcon").hidden = Boolean(unreadableName);
    elements.authKicker.textContent = "Bienvenido de nuevo";
    elements.authTitle.textContent = unreadableName ? `Hola, ${unreadableName}` : "Abre tu bóveda";
    elements.authDescription.textContent = "Esta bóveda no se puede abrir ahora.";
    $("#masterPolicy").hidden = true;
    elements.authError.textContent = "No se puede leer la bóveda. Conservamos los datos: abre Ayuda para restaurar una copia válida o revisa el almacenamiento del navegador.";
    elements.authSubmit.disabled = true;
    return;
  }
  authReadable = true;
  updateForgotButton(stored);
  showDeleteButton(exists);
  $("#addProfileButton").hidden = state.adding || state.demo || !exists || document.documentElement.dataset.mode === "demo";
  const name = exists ? activeProfileName() : null;
  const profile = name ? { username: name } : null;
  $("#authUsernameGroup").hidden = exists;
  $("#authUsername").required = !exists;
  $("#profileAvatar").hidden = !profile;
  $("#profileAvatar").textContent = profile ? Array.from(profile.username).slice(0, 2).join("").toLocaleUpperCase("es") : "";
  $("#authLockIcon").hidden = Boolean(profile);
  elements.confirmGroup.classList.toggle("hidden", exists);
  elements.confirmPassword.required = !exists;
  elements.masterPassword.autocomplete = exists ? "current-password" : "new-password";
  elements.authKicker.textContent = exists ? "Bienvenido de nuevo" : (state.adding ? "Nuevo usuario" : "Primer acceso");
  elements.authTitle.textContent = exists ? (profile ? `Hola, ${profile.username}` : "Abre tu bóveda") : (state.adding ? "Añade un usuario" : "Crea tu perfil");
  elements.authDescription.textContent = exists
    ? "Introduce tu clave maestra para descifrar tus contraseñas."
    : (state.adding ? "Cada usuario tiene su propia clave maestra y su propia bóveda." : "Elige tu usuario y una clave maestra para crear tu bóveda local.");
  elements.authSubmit.firstChild.textContent = exists ? "Entrar a mi bóveda " : "Crear perfil y bóveda ";
  updateAuthPolicy();
}

export function renderMasterAssessment(panel, password, username) {
  const assessment = assessMasterPassword(password, { username });
  panel.textContent = assessment.blocked
    ? assessment.reasons.join(" ")
    : `Longitud orientativa: ${assessment.level}.`;
  return assessment;
}

export function clearSuggestion() {
  $("#suggestionNote").hidden = true;
  $("#suggestionNote").textContent = "";
  $("#suggestionPhrase").hidden = true;
  $("#suggestionPhrase").textContent = "";
  $("#suggestionAckLabel").hidden = true;
  $("#suggestionAck").checked = false;
}

export function resetAuthForm() {
  elements.authForm.reset();
  elements.masterPassword.type = "password";
  elements.confirmPassword.type = "password";
  clearSuggestion();
}

// The phrase is only written into the form fields; it is never stored or logged.
export function suggestPassphrase() {
  const options = { words: 6, separator: "-" };
  const phrase = generatePassphrase(options);
  elements.masterPassword.value = phrase;
  elements.confirmPassword.value = phrase;
  elements.masterPassword.type = "text";
  elements.authError.textContent = "";
  $("#suggestionAck").checked = false;
  $("#suggestionAckLabel").hidden = false;
  const note = $("#suggestionNote");
  note.textContent = `Frase de ${options.words} palabras elegidas al azar (unos ${Math.round(passphraseEntropyBits(options))} bits). Anótala en papel ahora: no podemos recuperarla.`;
  note.hidden = false;
  // Shown in full because the input truncates long phrases and the person has to copy it down.
  $("#suggestionPhrase").textContent = phrase;
  $("#suggestionPhrase").hidden = false;
  updateAuthPolicy();
}

export function updateAuthPolicy() {
  const panel = $("#masterPolicy");
  panel.hidden = !authReadable || $("#authUsernameGroup").hidden;
  const blocked = !panel.hidden && renderMasterAssessment(
    $("#masterAssessment"), elements.masterPassword.value, $("#authUsername").value,
  ).blocked;
  const unconfirmed = !$("#suggestionAckLabel").hidden && !$("#suggestionAck").checked;
  elements.authSubmit.disabled = ctx.busy || !authReadable || blocked || unconfirmed;
}

export async function handleAuth(event) {
  event.preventDefault();
  elements.authError.textContent = "";
  const password = elements.masterPassword.value;
  if (ctx.busy || !authReadable) return;
  let username;
  if (!$("#authUsernameGroup").hidden) {
    try { username = normalizeUsername($("#authUsername").value); }
    catch (error) { elements.authError.textContent = error.message; return; }
    const assessment = assessMasterPassword(password, { username });
    if (assessment.blocked) { elements.authError.textContent = assessment.reasons.join(" "); return; }
    if (password !== elements.confirmPassword.value) { elements.authError.textContent = "Las claves no coinciden."; return; }
    if (!$("#suggestionAckLabel").hidden && !$("#suggestionAck").checked) { elements.authError.textContent = "Confirma que anotaste la frase antes de continuar."; return; }
  }
  // A new user exists in the index before encrypting, so its id and storage key are known.
  const previous = { store: ctx.store, profileId: state.profileId };
  let added = null;
  if (state.adding) {
    try { added = addProfile(localStorage, username); }
    catch (error) {
      elements.authError.textContent = error.name === "Error" ? error.message : "No se pudo guardar el usuario. Revisa el espacio disponible del navegador.";
      renderProfilePicker();
      return;
    }
    ctx.store = new VaultStore(localStorage, profileKeys(added.id).vault);
    state.profileId = added.id;
  }
  ctx.busy = true;
  const generation = ++ctx.session;
  elements.authSubmit.disabled = true;
  try {
    await withStorageLock(async () => {
      let creating = false;
      const opened = await openSession(ctx.store, password, () => {
        if (username === undefined) throw new Error("La bóveda ya no está disponible.");
        creating = true;
        return { version: 1, entries: [], profile: { version: 1, username } };
      }, () => generation === ctx.session);
      if (creating) { clearLastExport(); registerNewProfile(username); }
      if (generation !== ctx.session) throw new Error("Operación cancelada");
      state.keys = opened.keys;
      state.key = opened.keys.key;
      state.vault = opened.vault;
      $("#vaultNotice").textContent = opened.warning;
      $("#vaultNotice").hidden = !opened.warning;
    }, ctx.store);
    if (generation !== ctx.session || !state.key) {
      // The new user exists now; leave add mode so the screen shows it instead of «Añade un usuario».
      // Also clear the form so the just-typed master password or suggested phrase is not left on screen.
      if (added && state.adding) { state.adding = false; resetAuthForm(); configureAuth(); }
      return;
    }
    state.adding = false;
    resetAuthForm();
    unlockUi();
  } catch (error) {
    state.key = null;
    state.keys = null;
    if (added) {
      // Never leave an empty user behind; the other users are not touched.
      try { removeProfile(localStorage, added.id); } catch { /* The index is rebuilt from the vaults on the next load. */ }
      ctx.store = previous.store;
      state.profileId = previous.profileId;
      renderProfilePicker();
    }
    elements.authError.textContent = error.name === "StorageWriteError" ? error.message : "No se pudo abrir o guardar la bóveda. Revisa la clave, la copia y el espacio disponible.";
  } finally {
    ctx.busy = false;
    updateAuthPolicy();
  }
  if (state.key && !state.vault.profile) showProfileDialog();
}
