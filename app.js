"use strict";

import { MAX_FILE_BYTES, VaultStore, randomBytes, deriveKey, encryptVault, openVault, validateEnvelope } from "./vault.mjs";
import { parseCsv, planCsvImport } from "./csv.mjs";
import { SOURCE_LABELS, detectCsvSource, isBitwardenExport, planBitwardenExport } from "./importers.mjs";
import { PROFILE_KEY, normalizeUsername, readCachedProfile, cacheProfile } from "./profile.mjs";
import { openSession, rekeySession, RekeyVerificationError } from "./session.mjs";
import { createClipboardCleaner } from "./clipboard.mjs";
import { createLockPolicy, DEFAULT_SETTINGS, validateSettings } from "./settings.mjs";
import { assessMasterPassword, describeEntryPassword } from "./strength.mjs";
import { analyzeVault } from "./health.mjs";
import { generatePassphrase, passphraseEntropyBits } from "./passphrase.mjs";
import { passphraseWords } from "./wordlist-es.mjs";
import { APP_VERSION } from "./version.mjs";
import { firstSteps } from "./firststeps.mjs";
import { DuplicateNameError, PROFILES_KEY, MAIN_ID, MAX_PROFILES, profileKeys, loadProfiles, addProfile, renameProfile, removeProfile, setLastProfile } from "./profiles.mjs";
const PAGE_SIZE = 10;
const EXPORT_REMINDER_MS = 30 * 24 * 60 * 60 * 1000;
// The active profile decides which vault and which per-profile flags the app touches.
let store = new VaultStore(localStorage, profileKeys(MAIN_ID).vault);
let pendingImport = null;
let busy = false;
let session = 0;
let pendingCsv = null;
let csvPlan = null;
let csvSource = "";
let importIntent = "restore";
let updateInProgress = false;
let authReadable = false;
let rekeyPrevious = null;

const state = {
  profileId: MAIN_ID,
  adding: false,
  key: null,
  vault: { version: 1, entries: [] },
  filter: "all",
  page: 1,
  salt: null,
  iterations: null,
  demo: false,
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const lockPolicy = createLockPolicy({ lock: (message) => lockVault(message) });

const elements = {
  welcomeView: $("#welcomeView"), vaultView: $("#vaultView"), lockButton: $("#lockButton"),
  authForm: $("#authForm"), masterPassword: $("#masterPassword"), confirmPassword: $("#confirmPassword"),
  confirmGroup: $("#confirmGroup"), authKicker: $("#authKicker"), authTitle: $("#authTitle"),
  authDescription: $("#authDescription"), authSubmit: $("#authSubmit"), authError: $("#authError"),
  allCount: $("#allCount"), favoriteCount: $("#favoriteCount"), categoryNav: $("#categoryNav"),
  searchInput: $("#searchInput"), entryList: $("#entryList"), emptyState: $("#emptyState"),
  entryDialog: $("#entryDialog"), entryForm: $("#entryForm"), entryDialogTitle: $("#entryDialogTitle"),
  entryId: $("#entryId"), entrySite: $("#entrySite"), entryUsername: $("#entryUsername"),
  entryCategory: $("#entryCategory"), entryPassword: $("#entryPassword"), entryNotes: $("#entryNotes"),
  entryError: $("#entryError"), entryStrengthLabel: $("#entryStrengthLabel"),
  generatorDialog: $("#generatorDialog"), generatedPassword: $("#generatedPassword"),
  passwordLength: $("#passwordLength"), lengthValue: $("#lengthValue"), generatorStrengthFill: $("#generatorStrengthFill"),
  generatorStrengthLabel: $("#generatorStrengthLabel"), toast: $("#toast"), importFile: $("#importFile"),
};

function activeKeys() {
  return profileKeys(state.profileId);
}

// Refuses while an operation is in flight; otherwise locks first so a session never outlives its vault.
function selectProfile(id) {
  const keys = profileKeys(id);
  if (busy) return false;
  if (state.key || state.demo) lockVault();
  store = new VaultStore(localStorage, keys.vault);
  state.profileId = id;
  state.adding = false;
  try { if (loadProfiles(localStorage).profiles.some((p) => p.id === id)) setLastProfile(localStorage, id); }
  catch { /* Remembering the last profile is best effort. */ }
  configureAuth();
  return true;
}

// The greeting of the main profile keeps using the legacy cache; other profiles use the index.
function activeProfileName() {
  if (state.profileId === MAIN_ID) return readCachedProfile(localStorage)?.username ?? null;
  try { return loadProfiles(localStorage).profiles.find((p) => p.id === state.profileId)?.name ?? null; }
  catch { return null; }
}

// Called once a brand new vault exists. Never adopts a vault that was already there.
function registerNewProfile(username) {
  try {
    const { profiles } = loadProfiles(localStorage);
    if (profiles.some((p) => p.id === state.profileId)) renameProfile(localStorage, state.profileId, username);
    else if (profiles.length === 0 && state.profileId === MAIN_ID) addProfile(localStorage, username);
    setLastProfile(localStorage, state.profileId);
  } catch { /* The index is rebuilt from the vaults on the next load. */ }
}

function getStoredVault() {
  return store.read();
}

async function withStorageLock(operation, target = store) {
  if (!navigator.locks) throw new Error("Este navegador no permite guardar de forma segura. Utiliza una versión actual de Edge, Chrome o Firefox.");
  return navigator.locks.request(target.storageKey, operation);
}

async function persistVault(next) {
  if (!state.key || busy) throw new Error("Hay otra operación en curso o la bóveda está bloqueada.");
  busy = true;
  const generation = session;
  const target = store;
  try {
    const encrypted = await encryptVault(state.key, next, state.salt, state.iterations);
    await withStorageLock(() => {
      if (generation !== session || !state.key || target !== store) throw new Error("La bóveda se bloqueó antes de guardar. Vuelve a abrirla.");
      target.commit(encrypted);
    }, target);
    if (generation !== session || !state.key) throw new Error("La bóveda se bloqueó durante el guardado. Vuelve a abrirla para comprobar los cambios.");
    state.vault = next;
  } finally { busy = false; }
}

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

function chooseProfile(id) {
  if (id === state.profileId || !selectProfile(id)) return;
  resetAuthForm();
  elements.authError.textContent = "";
  configureAuth();
  elements.masterPassword.focus();
}

function startAddProfile() {
  if (busy || state.adding) return;
  state.adding = true;
  resetAuthForm();
  elements.authError.textContent = "";
  configureAuth();
  $("#authUsername").focus();
}

function cancelAddProfile() {
  if (busy || !state.adding) return;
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

function configureAuth() {
  let exists;
  renderProfilePicker();
  try { exists = state.adding ? false : Boolean(getStoredVault()); }
  catch {
    authReadable = false;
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

function renderMasterAssessment(panel, password, username) {
  const assessment = assessMasterPassword(password, { username });
  panel.textContent = assessment.blocked
    ? assessment.reasons.join(" ")
    : `Longitud orientativa: ${assessment.level}.`;
  return assessment;
}

function clearSuggestion() {
  $("#suggestionNote").hidden = true;
  $("#suggestionNote").textContent = "";
  $("#suggestionPhrase").hidden = true;
  $("#suggestionPhrase").textContent = "";
  $("#suggestionAckLabel").hidden = true;
  $("#suggestionAck").checked = false;
}

function resetAuthForm() {
  elements.authForm.reset();
  elements.masterPassword.type = "password";
  elements.confirmPassword.type = "password";
  clearSuggestion();
}

// The phrase is only written into the form fields; it is never stored or logged.
function suggestPassphrase() {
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

function updateAuthPolicy() {
  const panel = $("#masterPolicy");
  panel.hidden = !authReadable || $("#authUsernameGroup").hidden;
  const blocked = !panel.hidden && renderMasterAssessment(
    $("#masterAssessment"), elements.masterPassword.value, $("#authUsername").value,
  ).blocked;
  const unconfirmed = !$("#suggestionAckLabel").hidden && !$("#suggestionAck").checked;
  elements.authSubmit.disabled = busy || !authReadable || blocked || unconfirmed;
}

async function handleAuth(event) {
  event.preventDefault();
  elements.authError.textContent = "";
  const password = elements.masterPassword.value;
  if (busy || !authReadable) return;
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
  const previous = { store, profileId: state.profileId };
  let added = null;
  if (state.adding) {
    try { added = addProfile(localStorage, username); }
    catch (error) {
      elements.authError.textContent = error.name === "Error" ? error.message : "No se pudo guardar el usuario. Revisa el espacio disponible del navegador.";
      renderProfilePicker();
      return;
    }
    store = new VaultStore(localStorage, profileKeys(added.id).vault);
    state.profileId = added.id;
  }
  busy = true;
  const generation = ++session;
  elements.authSubmit.disabled = true;
  try {
    await withStorageLock(async () => {
      let creating = false;
      const opened = await openSession(store, password, () => {
        if (username === undefined) throw new Error("La bóveda ya no está disponible.");
        creating = true;
        return { version: 1, entries: [], profile: { version: 1, username } };
      }, () => generation === session);
      if (creating) { clearLastExport(); registerNewProfile(username); }
      if (generation !== session) throw new Error("Operación cancelada");
      state.key = opened.key;
      state.salt = opened.salt;
      state.iterations = opened.iterations;
      state.vault = opened.vault;
      $("#vaultNotice").textContent = opened.warning;
      $("#vaultNotice").hidden = !opened.warning;
    }, store);
    if (generation !== session || !state.key) {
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
    state.salt = null;
    state.iterations = null;
    if (added) {
      // Never leave an empty user behind; the other users are not touched.
      try { removeProfile(localStorage, added.id); } catch { /* The index is rebuilt from the vaults on the next load. */ }
      store = previous.store;
      state.profileId = previous.profileId;
      renderProfilePicker();
    }
    elements.authError.textContent = error.name === "StorageWriteError" ? error.message : "No se pudo abrir o guardar la bóveda. Revisa la clave, la copia y el espacio disponible.";
  } finally {
    busy = false;
    updateAuthPolicy();
  }
  if (state.key && !state.vault.profile) showProfileDialog();
}

function unlockUi() {
  elements.welcomeView.classList.add("hidden");
  elements.vaultView.classList.remove("hidden");
  elements.lockButton.classList.remove("hidden");
  state.filter = "all";
  state.page = 1;
  elements.searchInput.value = "";
  renderProfile();
  renderEntries();
  $("#settingsButton").disabled = state.demo;
  $("#changeKeyButton").disabled = state.demo;
  $("#healthButton").disabled = state.demo;
  $("#switchUserButton").disabled = state.demo;
  updateExportReminder();
  lockPolicy.start(state.vault.settings || DEFAULT_SETTINGS, document.hidden);
}

function lockVault(message = "Bóveda bloqueada") {
  session += 1;
  state.key = null;
  state.salt = null;
  state.iterations = null;
  $("#vaultNotice").textContent = "";
  $("#vaultNotice").hidden = true;
  $("#backupReminder").hidden = true;
  $("#firstSteps").hidden = true;
  $("#sidebarFooter").classList.remove("open");
  $("#menuToggle").setAttribute("aria-expanded", "false");
  $("#updateExportButton").hidden = true;
  state.vault = { version: 1, entries: [] };
  state.page = 1;
  lockPolicy.stop();
  $("#healthDialog").close();
  clearHealth();
  $("#settingsDialog").close();
  $("#settingsForm").reset();
  $("#settingsError").textContent = "";
  $("#changeKeyDialog").close();
  resetChangeKeyDialog();
  rekeyPrevious = null;
  $("#rekeyRecovery").hidden = true;
  $("#rekeyDeletePrevious").disabled = true;
  $("#rekeyRecoveryStatus").textContent = "";
  elements.entryForm.reset();
  resetAuthForm();
  $("#profileForm").reset();
  $("#profileDialog").close();
  $("#helpDialog").close();
  $("#vaultGreeting").textContent = "Tu espacio privado";
  $("#importForm").reset();
  pendingImport = null;
  clearCsv();
  $("#csvDialog").close();
  $("#importDialog").close();
  for (const id of ["masterPassword", "confirmPassword", "entryPassword"]) document.getElementById(id).type = "password";
  elements.generatedPassword.textContent = "";
  elements.entryList.replaceChildren();
  $("#entryPaginationBottom").hidden = true;
  $("#entryPaginationBottom .page-summary").textContent = "";
  elements.categoryNav.replaceChildren();
  elements.searchInput.value = "";
  elements.allCount.textContent = "0";
  elements.favoriteCount.textContent = "0";
  elements.entryDialog.close();
  elements.generatorDialog.close();
  elements.vaultView.classList.add("hidden");
  elements.lockButton.classList.add("hidden");
  elements.welcomeView.classList.remove("hidden");
  if (state.demo) {
    state.demo = false;
    $(".privacy-pill").textContent = "Solo en este PC";
  }
  configureAuth();
  elements.masterPassword.focus();
  showToast(message);
}

function resetInactivityTimer() {
  if (!state.key) return;
  lockPolicy.activity();
}

function showSettings() {
  if (!state.key || state.demo || busy) return;
  const settings = state.vault.settings || DEFAULT_SETTINGS;
  $("#idleMinutes").value = String(settings.idleMinutes);
  $("#hiddenSeconds").value = String(settings.hiddenSeconds);
  $("#settingsError").textContent = "";
  $("#settingsDialog").showModal();
  $("#idleMinutes").focus();
  setFlag(activeKeys().lockReviewed);
  renderFirstSteps();
}

async function saveSettings(event) {
  event.preventDefault();
  if (!state.key || state.demo || busy) return;
  try {
    const settings = validateSettings({ idleMinutes: Number($("#idleMinutes").value), hiddenSeconds: Number($("#hiddenSeconds").value) });
    await persistVault({ ...state.vault, settings });
    // A late save must not start a new grace period while the window is hidden.
    if (document.hidden) { lockVault("Ajustes guardados. Bóveda bloqueada al salir de la ventana"); return; }
    lockPolicy.start(settings, document.hidden);
    $("#settingsDialog").close();
    showToast("Ajustes de bloqueo guardados y cifrados.");
  } catch (error) { if (state.key) $("#settingsError").textContent = error.message; }
}

function updateChangeKeyPolicy() {
  const assessment = renderMasterAssessment(
    $("#changeKeyAssessment"), $("#nextKey").value, state.vault.profile?.username,
  );
  $("#saveChangeKey").disabled = busy || assessment.blocked;
  return assessment;
}

function resetChangeKeyDialog() {
  $("#changeKeyForm").reset();
  $("#changeKeyFields").disabled = false;
  $("#changeKeyError").textContent = "";
  $("#changeKeyAssessment").textContent = "";
  $("#saveChangeKey").disabled = true;
  for (const id of ["currentKey", "nextKey", "confirmKey"]) document.getElementById(id).type = "password";
}

function showChangeKey() {
  if (!state.key || state.demo || busy) return;
  resetChangeKeyDialog();
  updateChangeKeyPolicy();
  $("#changeKeyDialog").showModal();
  $("#currentKey").focus();
}

async function saveChangeKey(event) {
  event.preventDefault();
  const dialog = $("#changeKeyDialog");
  if (!state.key || state.demo || busy || !dialog.open) return;
  const errorText = $("#changeKeyError");
  errorText.textContent = "";
  const assessment = updateChangeKeyPolicy();
  if (assessment.blocked) { errorText.textContent = assessment.reasons.join(" "); return; }
  const current = $("#currentKey").value;
  const next = $("#nextKey").value;
  if (next !== $("#confirmKey").value) { errorText.textContent = "Las claves nuevas no coinciden."; return; }

  busy = true;
  $("#changeKeyFields").disabled = true;
  $("#saveChangeKey").disabled = true;
  const generation = session;
  const target = store;
  const isUnlocked = () => generation === session && Boolean(state.key) && target === store;
  try {
    await withStorageLock(() => rekeySession(target, {
      current, next, vault: state.vault,
      isCurrent: () => isUnlocked() && dialog.open,
      onCommit: ({ key, salt, iterations, previous }) => {
        state.key = key;
        state.salt = salt;
        state.iterations = iterations;
        rekeyPrevious = previous;
        clearLastExport();
      },
    }));
    if (!isUnlocked()) return;
    dialog.close();
    resetChangeKeyDialog();
    $("#rekeyRecoveryStatus").textContent = "";
    $("#rekeyRecovery").hidden = false;
    updateExportReminder();
    $("#rekeyDeletePrevious").disabled = rekeyPrevious === null;
    $("#rekeyRecoveryTitle").focus();
    showToast("Clave maestra cambiada.");
  } catch (error) {
    if (!isUnlocked()) return;
    if (error instanceof RekeyVerificationError) lockVault(error.message);
    else if (dialog.open) errorText.textContent = error.message;
  } finally {
    busy = false;
    $("#changeKeyFields").disabled = false;
    if (dialog.open) updateChangeKeyPolicy();
    if (!state.key) updateAuthPolicy();
  }
}

async function deleteRekeyBackup() {
  if (!state.key || busy || rekeyPrevious === null) return;
  const previous = rekeyPrevious;
  const generation = session;
  const target = store;
  if (!(await confirmAction({ title: "Eliminar la copia anterior", message: "Es irreversible. Los archivos exportados fuera de ClaveLocal se conservan.", confirmText: "Eliminar copia local", danger: true }))) return;
  if (generation !== session || busy) return;
  try {
    await withStorageLock(() => {
      if (generation !== session || !state.key || busy || target !== store) return;
      target.removePreviousBackup(previous);
      rekeyPrevious = null;
      $("#rekeyDeletePrevious").disabled = true;
      $("#rekeyRecoveryStatus").textContent = "Copia anterior local eliminada.";
    });
  } catch (error) {
    if (generation === session && state.key) $("#rekeyRecoveryStatus").textContent = error.message;
  }
}

function clearHealth() {
  for (const id of ["healthWeak", "healthReused", "healthStale"]) $(`#${id}`).replaceChildren();
  for (const id of ["healthSummary", "healthVerdict"]) $(`#${id}`).textContent = "";
  $("#healthMeter").style.width = "0";
}

function healthRow(entry, compact = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = compact ? "health-chip" : "health-row";
  const full = entry.username ? `${entry.site} · ${entry.username}` : entry.site;
  if (compact) {
    button.textContent = entry.site;
    button.title = full;
  } else {
    const site = document.createElement("strong");
    site.textContent = entry.site;
    button.append(site);
    if (entry.username) {
      const user = document.createElement("span");
      user.textContent = entry.username;
      button.append(user);
    }
  }
  button.addEventListener("click", () => { $("#healthDialog").close(); openEntryDialog(entry); });
  return button;
}

function healthList(list, ids, byId, emptyText) {
  list.replaceChildren();
  if (!ids.length) { const empty = document.createElement("p"); empty.className = "health-empty"; empty.textContent = emptyText; list.append(empty); return; }
  for (const id of ids) {
    const entry = byId.get(id);
    if (!entry) continue;
    const item = document.createElement("li");
    item.append(healthRow(entry));
    list.append(item);
  }
}

const HEALTH_TABS = ["Reused", "Weak", "Stale"];
const HEALTH_CHIP_LIMIT = 6;

function selectHealthTab(name, focus = false) {
  for (const tab of HEALTH_TABS) {
    const on = tab === name;
    const button = $(`#healthTab${tab}`);
    button.setAttribute("aria-selected", String(on));
    button.tabIndex = on ? 0 : -1;
    $(`#healthPanel${tab}`).hidden = !on;
    if (on && focus) button.focus();
  }
  $(".health-body").scrollTop = 0;
}

function showHealth() {
  if (!state.key || state.demo || busy) return;
  const result = analyzeVault(state.vault);
  const byId = new Map(state.vault.entries.map((entry) => [entry.id, entry]));
  const weak = $("#healthWeak"), stale = $("#healthStale"), reused = $("#healthReused");
  healthList(weak, result.weak, byId, "No hay claves cortas o predecibles.");
  healthList(stale, result.stale, byId, `Ninguna entrada lleva más de ${result.staleDays} días sin editarse.`);
  reused.replaceChildren();
  if (!result.reused.length) { const empty = document.createElement("p"); empty.className = "health-empty"; empty.textContent = "No hay claves repetidas."; reused.append(empty); }
  for (const ids of result.reused) {
    const group = document.createElement("div");
    group.className = "health-group";
    const label = document.createElement("p");
    label.textContent = `La misma contraseña en ${ids.length} entradas`;
    const chips = document.createElement("div");
    chips.className = "health-chips";
    const entries = ids.filter((id) => byId.has(id)).map((id) => byId.get(id));
    entries.forEach((entry, index) => {
      const chip = healthRow(entry, true);
      if (index >= HEALTH_CHIP_LIMIT) chip.hidden = true;
      chips.append(chip);
    });
    group.append(label, chips);
    if (entries.length > HEALTH_CHIP_LIMIT) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "text-button";
      more.textContent = `Ver ${entries.length - HEALTH_CHIP_LIMIT} más`;
      more.addEventListener("click", () => { for (const chip of chips.querySelectorAll("[hidden]")) chip.hidden = false; more.remove(); });
      group.append(more);
    }
    reused.append(group);
  }
  const flagged = new Set([...result.weak, ...result.stale, ...result.reused.flat()]);
  const clean = Math.max(0, result.total - flagged.size);
  $("#healthCountReused").textContent = String(result.reused.length);
  $("#healthCountWeak").textContent = String(result.weak.length);
  $("#healthCountStale").textContent = String(result.stale.length);
  $("#healthVerdict").textContent = !result.total ? "Aún no hay entradas que revisar."
    : flagged.size ? `${flagged.size} de ${result.total} entradas necesitan atención.` : "Todo en orden: no hay nada que corregir.";
  $("#healthMeter").style.width = `${result.total ? Math.round((clean / result.total) * 100) : 100}%`;
  $("#healthSummary").textContent = `${result.total} entradas revisadas: ${result.weak.length} cortas o predecibles, ${result.reused.length} grupos repetidos, ${result.stale.length} sin editar desde hace más de ${result.staleDays} días.`;
  const counts = { Reused: result.reused.length, Weak: result.weak.length, Stale: result.stale.length };
  selectHealthTab(HEALTH_TABS.find((tab) => counts[tab] > 0) || "Reused");
  $("#healthDialog").showModal();
  $("#healthTitle").focus();
  setFlag(activeKeys().healthReviewed);
  renderFirstSteps();
}

function createButton(label, iconPath, handler, className = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.setAttribute("aria-label", label);
  button.title = label;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", iconPath);
  svg.append(path);
  button.append(svg);
  button.addEventListener("click", handler);
  return button;
}

function renderEntries() {
  elements.entryList.replaceChildren();
  const query = elements.searchInput.value.trim().toLocaleLowerCase("es");
  const filtered = state.vault.entries
    .filter((entry) => state.filter === "all" || (state.filter === "favorites" ? entry.favorite : entry.category === state.filter))
    .filter((entry) => `${entry.site} ${entry.username}`.toLocaleLowerCase("es").includes(query))
    .sort((a, b) => a.site.localeCompare(b.site, "es"));

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  state.page = Math.max(1, Math.min(state.page, pageCount));
  const start = (state.page - 1) * PAGE_SIZE;
  for (const entry of filtered.slice(start, start + PAGE_SIZE)) {
    const card = document.createElement("article");
    card.className = "entry-card";

    const avatar = document.createElement("div");
    avatar.className = "site-avatar";
    avatar.textContent = entry.site.slice(0, 1).toUpperCase();

    const main = document.createElement("div");
    main.className = "entry-main";
    const site = document.createElement("strong");
    site.textContent = entry.site;
    const category = document.createElement("small");
    category.textContent = entry.category;
    main.append(site, category);

    const user = document.createElement("div");
    user.className = "entry-user";
    const username = document.createElement("strong");
    username.textContent = entry.username || "Sin usuario";
    const passwordMask = document.createElement("small");
    passwordMask.textContent = "••••••••••••";
    user.append(username, passwordMask);

    const actions = document.createElement("div");
    actions.className = "entry-actions";
    const favoriteButton = createButton(entry.favorite ? "Quitar de favoritas" : "Añadir a favoritas", entry.favorite ? "M12 20.5 3.8 13A5 5 0 0 1 11 6.1l1 .9 1-.9A5 5 0 0 1 20.2 13L12 20.5Z" : "M12 20.5 3.8 13A5 5 0 0 1 11 6.1l1 .9 1-.9A5 5 0 0 1 20.2 13L12 20.5Z", () => toggleFavorite(entry.id));
    favoriteButton.classList.add("favorite-toggle");
    favoriteButton.classList.toggle("on", Boolean(entry.favorite));
    favoriteButton.setAttribute("aria-pressed", String(Boolean(entry.favorite)));
    actions.append(
      favoriteButton,
      createButton("Copiar contraseña", "M8 8h11v11H8V8Zm-3 8H4V4h12v1", () => copySecret(entry.password)),
      createButton("Editar", "m4 20 4.2-1 10.7-10.7-3.2-3.2L5 15.8 4 20Zm9.8-12.8 3.2 3.2", () => openEntryDialog(entry)),
      createButton("Eliminar", "M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5", () => deleteEntry(entry), "danger")
    );
    card.append(avatar, main, user, actions);
    elements.entryList.append(card);
  }

  elements.emptyState.classList.toggle("hidden", filtered.length > 0);
  $("#emptyStateTitle").textContent = state.vault.entries.length ? "No hay coincidencias" : "Tu bóveda está esperando";
  $("#emptyStateDescription").textContent = state.vault.entries.length ? "Prueba otra búsqueda o categoría." : "Crea tu primera contraseña segura y tenla siempre a mano.";
  $("#emptyNewButton").hidden = state.vault.entries.length > 0;
  const pagination = $("#entryPaginationBottom");
  pagination.hidden = filtered.length === 0;
  pagination.querySelector(".page-summary").textContent = filtered.length ? `${start + 1}–${Math.min(start + PAGE_SIZE, filtered.length)} de ${filtered.length} · Página ${state.page} de ${pageCount}` : "";
  pagination.querySelector(".page-actions").hidden = pageCount === 1;
  renderFirstSteps();
  pagination.querySelector('[data-page-step="-1"]').disabled = state.page === 1;
  pagination.querySelector('[data-page-step="1"]').disabled = state.page === pageCount;
  elements.allCount.textContent = String(state.vault.entries.length);
  elements.favoriteCount.textContent = String(state.vault.entries.filter((entry) => entry.favorite).length);
  renderCategoryNav();
}

function renderCategoryNav() {
  const counts = new Map();
  for (const entry of state.vault.entries) counts.set(entry.category, (counts.get(entry.category) || 0) + 1);
  elements.categoryNav.replaceChildren();
  for (const category of ["Personal", "Trabajo", "Finanzas", "Redes", "Otros"]) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `nav-item${state.filter === category ? " active" : ""}`;
    const icon = document.createElement("span"); icon.className = "nav-icon"; icon.textContent = "·";
    const label = document.createElement("span"); label.textContent = category;
    const count = document.createElement("b"); count.textContent = String(counts.get(category) || 0);
    button.append(icon, label, count);
    button.addEventListener("click", () => setFilter(category));
    elements.categoryNav.append(button);
  }
  $$("[data-view]").forEach((button) => button.classList.toggle("active", button.dataset.view === state.filter));
}

function setFilter(filter) {
  state.filter = filter;
  state.page = 1;
  renderEntries();
}

function openEntryDialog(entry = null) {
  elements.entryForm.reset();
  elements.entryError.textContent = "";
  elements.entryId.value = entry?.id || "";
  elements.entrySite.value = entry?.site || "";
  elements.entryUsername.value = entry?.username || "";
  elements.entryCategory.value = entry?.category || "Personal";
  elements.entryPassword.value = entry?.password || generatePassword();
  elements.entryNotes.value = entry?.notes || "";
  elements.entryDialogTitle.textContent = entry ? "Editar contraseña" : "Nueva contraseña";
  elements.entryStrengthLabel.textContent = describeEntryPassword(elements.entryPassword.value);
  elements.entryDialog.showModal();
  elements.entrySite.focus();
}

async function saveEntry(event) {
  event.preventDefault();
  if (event.submitter?.value === "cancel") { elements.entryForm.reset(); elements.entryDialog.close(); return; }
  if (state.demo) { showToast("La demo usa solo datos ficticios. Descarga la app para crear tu bóveda."); return; }
  elements.entryError.textContent = "";
  const site = elements.entrySite.value.trim();
  const password = elements.entryPassword.value;
  if (!site || !password) {
    elements.entryError.textContent = "El sitio y la contraseña son obligatorios.";
    return;
  }
  const id = elements.entryId.value;
  const existing = state.vault.entries.find((entry) => entry.id === id);
  const entry = {
    id: id || crypto.randomUUID(),
    site,
    username: elements.entryUsername.value.trim(),
    category: elements.entryCategory.value,
    password,
    notes: elements.entryNotes.value.trim(),
    favorite: existing?.favorite || false,
    updatedAt: new Date().toISOString(),
  };
  const next = structuredClone(state.vault);
  if (existing) Object.assign(next.entries.find((item) => item.id === id), entry);
  else next.entries.push(entry);
  try { await persistVault(next); }
  catch (error) { elements.entryError.textContent = error.message; return; }
  elements.entryDialog.close();
  elements.entryForm.reset();
  renderEntries();
  showToast(existing ? "Contraseña actualizada" : "Contraseña guardada");
}

async function toggleFavorite(id) {
  if (state.demo) { showToast("Demo: los cambios no se guardan."); return; }
  const next = structuredClone(state.vault);
  const entry = next.entries.find((item) => item.id === id);
  if (!entry) return;
  entry.favorite = !entry.favorite;
  try { await persistVault(next); } catch (error) { showToast(error.message); return; }
  renderEntries();
  showToast(entry.favorite ? `${entry.site} añadida a favoritas` : `${entry.site} quitada de favoritas`);
}

async function deleteEntry(entry) {
  if (state.demo) return;
  if (!(await confirmAction({ title: `Eliminar ${entry.site}`, message: "Se borrará esta contraseña de tu bóveda. No se puede deshacer.", confirmText: "Eliminar contraseña", danger: true }))) return;
  const next = { ...state.vault, entries: state.vault.entries.filter((item) => item.id !== entry.id) };
  try { await persistVault(next); } catch (error) { showToast(error.message); return; }
  renderEntries();
  showToast("Contraseña eliminada");
}

function unbiasedIndex(max) {
  const limit = Math.floor(256 / max) * max;
  const buffer = new Uint8Array(1);
  do crypto.getRandomValues(buffer); while (buffer[0] >= limit);
  return buffer[0] % max;
}

function secureShuffle(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = unbiasedIndex(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function generatePassword() {
  const sets = [];
  if ($("#useUppercase").checked) sets.push("ABCDEFGHJKLMNPQRSTUVWXYZ");
  if ($("#useLowercase").checked) sets.push("abcdefghijkmnopqrstuvwxyz");
  if ($("#useNumbers").checked) sets.push("23456789");
  if ($("#useSymbols").checked) sets.push("!@#$%^&*()-_=+[]{};:,.?");
  if (!sets.length) {
    $("#useLowercase").checked = true;
    sets.push("abcdefghijkmnopqrstuvwxyz");
  }
  const length = Math.max(Number(elements.passwordLength.value), sets.length);
  const password = sets.map((set) => set[unbiasedIndex(set.length)]);
  const combined = sets.join("");
  while (password.length < length) password.push(combined[unbiasedIndex(combined.length)]);
  return secureShuffle(password).join("");
}

function strengthOf(password) {
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^A-Za-z0-9]/.test(password)) pool += 28;
  const entropy = password.length * Math.log2(Math.max(pool, 1));
  if (entropy < 50) return { label: "Débil", width: 25, color: "#ff7b86" };
  if (entropy < 75) return { label: "Aceptable", width: 50, color: "#f2c86b" };
  if (entropy < 100) return { label: "Fuerte", width: 75, color: "#7de0d2" };
  return { label: "Muy fuerte", width: 100, color: "#7cf5bc" };
}

function updateStrength(password, fill, label) {
  const strength = strengthOf(password);
  fill.style.width = `${strength.width}%`;
  fill.style.background = strength.color;
  label.textContent = `Estimación por longitud y variedad · ${password.length} caracteres. No detecta frases predecibles.`;
}

function refreshGeneratedPassword() {
  const phrase = $("#modePassphrase").checked;
  $("#passwordOptions").hidden = phrase;
  $("#passphraseOptions").hidden = !phrase;
  if (!phrase) {
    const password = generatePassword();
    elements.generatedPassword.textContent = password;
    updateStrength(password, elements.generatorStrengthFill, elements.generatorStrengthLabel);
    return;
  }
  const options = { words: Number($("#passphraseWords").value), separator: $("#passphraseSeparator").value, capitalize: $("#passphraseCapitalize").checked, addNumber: $("#passphraseNumber").checked };
  elements.generatedPassword.textContent = generatePassphrase(options);
  const bits = passphraseEntropyBits(options);
  elements.generatorStrengthFill.style.width = `${bits < 50 ? 25 : bits < 75 ? 60 : 100}%`;
  elements.generatorStrengthFill.style.background = bits < 50 ? "#ff7b86" : bits < 75 ? "#f2c86b" : "#7cf5bc";
  elements.generatorStrengthLabel.textContent = `Unos ${Math.round(bits)} bits: ${options.words} palabras elegidas al azar de una lista pública de ${passphraseWords.length}${options.addNumber ? " y un dígito" : ""}. Solo vale si la elección es realmente aleatoria; no sustituyas palabras.`;
}

function openGenerator() {
  refreshGeneratedPassword();
  elements.generatorDialog.showModal();
}

const clipboardCleaner = createClipboardCleaner({
  clipboard: { readText: () => navigator.clipboard.readText(), writeText: (value) => navigator.clipboard.writeText(value) },
  onBlocked: () => showToast("El navegador no permitió limpiar el portapapeles. Copia otro texto para reemplazar la contraseña."),
});

async function copySecret(value) {
  try {
    const invoke = window.__TAURI__?.core?.invoke;
    if (invoke) {
      await invoke("copy_secret", { text: value });
      showToast("Copiada. Intentaremos limpiarla en 30 segundos o al cerrar, si no ha cambiado.");
    } else {
      await clipboardCleaner.copySecret(value);
      showToast("Copiada. Intentaremos limpiarla en 30 segundos; el navegador puede impedirlo.");
    }
  } catch {
    showToast("No se pudo copiar. Revisa el permiso del portapapeles.");
  }
}

function clearLastExport() {
  const keys = activeKeys();
  for (const key of [keys.lastExport, keys.lockReviewed, keys.healthReviewed, keys.dismissed]) {
    try { localStorage.removeItem(key); }
    catch { /* Reminder metadata is best effort. */ }
  }
}

function readFlag(key) {
  try { return localStorage.getItem(key) === "1"; }
  catch { return false; }
}

function setFlag(key) {
  try { localStorage.setItem(key, "1"); }
  catch { /* Onboarding progress is best effort. */ }
}

const STEP_ACTIONS = {
  entry: () => openEntryDialog(),
  lock: () => showSettings(),
  health: () => showHealth(),
};

function renderFirstSteps() {
  const section = $("#firstSteps");
  const hidden = !state.key || state.demo || readFlag(activeKeys().dismissed);
  const result = firstSteps({
    entryCount: state.vault?.entries?.length || 0,
    lockReviewed: readFlag(activeKeys().lockReviewed),
    healthReviewed: readFlag(activeKeys().healthReviewed),
  });
  section.hidden = hidden || result.complete;
  if (section.hidden) return;
  $("#firstStepsProgress").textContent = `${result.done} de ${result.total}`;
  const list = $("#firstStepsList");
  list.replaceChildren();
  for (const [index, step] of result.steps.entries()) {
    const item = document.createElement("li");
    item.dataset.done = String(step.done);
    const mark = document.createElement("span");
    mark.className = "step-mark";
    mark.textContent = step.done ? "✓" : String(index + 1);
    mark.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    const title = document.createElement("span");
    title.className = "step-title";
    title.textContent = step.title;
    const hint = document.createElement("span");
    hint.className = "step-hint";
    hint.textContent = step.done ? "Hecho" : step.hint;
    text.append(title, hint);
    item.append(mark, text);
    if (!step.done) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary-button";
      button.textContent = step.action;
      button.addEventListener("click", () => STEP_ACTIONS[step.id]());
      item.append(button);
    }
    list.append(item);
  }
}

function updateExportReminder() {
  const reminder = $("#backupReminder");
  reminder.hidden = true;
  if (!state.key || state.demo || !$("#rekeyRecovery").hidden) return;
  let recent = false;
  try {
    const raw = localStorage.getItem(activeKeys().lastExport);
    const timestamp = Date.parse(raw);
    const age = Date.now() - timestamp;
    recent = age >= 0 && age < EXPORT_REMINDER_MS && new Date(timestamp).toISOString() === raw;
  } catch { /* Show the reminder when its date is unavailable. */ }
  reminder.hidden = recent;
}

function exportVault() {
  if (state.demo) { showToast("La demo no contiene una bóveda para exportar."); return; }
  if (!state.key || busy) return;
  try {
    const stored = validateEnvelope(JSON.parse(localStorage.getItem(store.storageKey)));
    downloadEnvelope(stored);
  } catch { showToast("No se pudo solicitar la descarga de la copia cifrada."); return; }
  try { localStorage.setItem(activeKeys().lastExport, new Date().toISOString()); }
  catch { /* The requested download can still complete. */ }
  updateExportReminder();
}

function downloadEnvelope(stored, suffix = "copia") {
  const blob = new Blob([JSON.stringify(stored, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `clavelocal-${suffix}-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Descarga de copia cifrada solicitada");
}

function expectedError(message) {
  const error = new Error(message);
  error.expected = true;
  return error;
}

async function importVault(file) {
  if (!file) return;
  if (state.demo || busy) return;
  const isCsv = /\.csv$/i.test(file.name);
  try {
    if (isCsv) {
      if (!state.key) throw new Error("Abre o crea tu bóveda antes de importar un CSV.");
      const generation = session;
      if (file.size > MAX_FILE_BYTES) throw new Error("El CSV supera 4 MiB.");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (generation !== session || !state.key) return;
      pendingCsv = parseCsv(text);
      csvSource = detectCsvSource(pendingCsv.headers);
      renderCsvMapping();
      $("#csvDialog").showModal();
      return;
    }
    if (file.size > MAX_FILE_BYTES) throw new Error();
    const generation = session;
    const data = JSON.parse(await file.text());
    if (generation !== session) return;
    if (isBitwardenExport(data)) {
      if (!state.key) throw expectedError("Abre o crea tu bóveda antes de importar desde otro gestor.");
      if (importIntent === "restore") throw expectedError("Este archivo es una exportación de Bitwarden. Usa «Importar desde otro gestor», no «Restaurar copia».");
      try { csvPlan = planBitwardenExport(data, state.vault); } catch (error) { error.expected = true; throw error; }
      pendingCsv = null;
      csvSource = "bitwarden-json";
      clearCsvView();
      $("#csvSource").textContent = "Origen detectado: Bitwarden (JSON sin cifrar).";
      renderCsvPlan();
      $("#csvDialog").showModal();
      return;
    }
    pendingImport = validateEnvelope(data);
    if (importIntent === "other") { pendingImport = null; throw expectedError("Esto parece una copia cifrada de ClaveLocal. Usa «Restaurar copia» para recuperarla."); }
    $("#importForm").reset();
    $("#importError").textContent = "";
    $("#importDialog").showModal();
    $("#importPassword").focus();
  } catch (error) {
    showToast(isCsv || error.expected ? error.message : "El archivo no es una copia válida de ClaveLocal");
  } finally {
    elements.importFile.value = "";
  }
}

function clearCsvView() {
  $("#csvForm").reset();
  $("#csvMapping").replaceChildren();
  $("#csvIssues").replaceChildren();
  $("#csvSummary").textContent = "";
  $("#csvNotice").textContent = "";
  $("#csvSource").textContent = "";
  $("#csvError").textContent = "";
  $("#confirmCsv").disabled = true;
}

function clearCsv() {
  pendingCsv = null; csvPlan = null; csvSource = "";
  clearCsvView();
}

function renderCsvMapping() {
  $("#csvForm").reset();
  $("#csvMapping").replaceChildren();
  $("#csvSource").textContent = `Origen detectado: ${SOURCE_LABELS[csvSource] ?? SOURCE_LABELS.generico}.`;
  for (const [field, labelText] of Object.entries({ site: "Nombre o sitio", url: "URL", username: "Usuario", password: "Contraseña", notes: "Notas" })) {
    const container = document.createElement("div");
    const label = document.createElement("label");
    label.htmlFor = `csv-${field}`; label.textContent = labelText;
    const select = document.createElement("select");
    select.id = `csv-${field}`; select.dataset.field = field;
    select.add(new Option("No importar", "-1"));
    pendingCsv.headers.forEach((header, index) => select.add(new Option(`${index + 1}: ${header.slice(0, 80)}`, String(index))));
    select.value = String(pendingCsv.mapping[field]);
    select.addEventListener("change", updateCsvPlan);
    container.append(label, select); $("#csvMapping").append(container);
  }
  updateCsvPlan();
}

function updateCsvPlan() {
  csvPlan = null;
  $("#csvAcknowledge").checked = false;
  $("#csvError").textContent = "";
  $("#csvIssues").replaceChildren();
  $("#csvNotice").textContent = "";
  $("#confirmCsv").disabled = true;
  try {
    if (!pendingCsv || !state.key || state.demo) throw new Error("Abre una bóveda para importar.");
    const mapping = Object.fromEntries($$("#csvMapping select").map((select) => [select.dataset.field, Number(select.value)]));
    csvPlan = planCsvImport(pendingCsv, mapping, state.vault);
    renderCsvPlan();
  } catch (error) { $("#csvError").textContent = error.message; $("#csvSummary").textContent = "No se ha guardado ningún cambio."; }
}

function renderCsvPlan() {
  $("#csvAcknowledge").checked = false;
  $("#csvIssues").replaceChildren();
  const skipped = csvPlan.skipped ? ` ${csvPlan.skipped} omitidos por no ser inicios de sesión.` : "";
  $("#csvSummary").textContent = `${csvPlan.total} registros: ${csvPlan.entries.length} nuevos, ${csvPlan.duplicates} duplicados exactos y ${csvPlan.issues.length} no válidos.${skipped} Las entradas existentes se conservarán.`;
  const lost = [csvPlan.totp ? `${csvPlan.totp} con códigos TOTP` : "", csvPlan.fields ? `${csvPlan.fields} con campos personalizados` : ""].filter(Boolean);
  $("#csvNotice").textContent = lost.length ? `Hay entradas ${lost.join(" y ")} que ClaveLocal no importa. No elimines tu origen hasta haberlos migrado.` : "";
  for (const issue of csvPlan.issues.slice(0, 20)) {
    const item = document.createElement("li"); item.textContent = `Registro ${issue.row}: ${issue.reason}.`; $("#csvIssues").append(item);
  }
  $("#confirmCsv").disabled = csvPlan.entries.length === 0;
}

async function confirmCsv(event) {
  event.preventDefault();
  if (!state.key || state.demo || busy || !csvPlan?.entries.length || !$("#csvAcknowledge").checked) return;
  const count = csvPlan.entries.length;
  const next = { ...state.vault, entries: [...state.vault.entries, ...csvPlan.entries] };
  $("#confirmCsv").disabled = true;
  try {
    await persistVault(next);
    $("#csvDialog").close();
    clearCsv();
    state.page = 1;
    renderEntries();
    showToast(`${count} contraseñas importadas y cifradas. Verifica tus entradas y exporta una copia cifrada.`);
  } catch (error) { $("#csvError").textContent = error.message; $("#confirmCsv").disabled = false; }
}

async function confirmImport(event) {
  event.preventDefault();
  if (busy || !pendingImport) return;
  busy = true;
  const generation = session;
  const imported = pendingImport;
  const target = store;
  const pid = state.profileId;
  try {
    const password = $("#importPassword").value;
    const opened = await openVault(password, imported);
    const salt = randomBytes(16);
    const key = await deriveKey(password, salt);
    const migrated = await encryptVault(key, opened.vault, salt);
    if (session !== generation || pendingImport !== imported) return;
    if (!(await confirmAction({ title: "Reemplazar la bóveda", message: `Copia verificada con ${opened.vault.entries.length} entradas. Conservaremos una copia cifrada anterior cuando exista.`, confirmText: "Reemplazar bóveda", danger: true }))) return;
    await withStorageLock(() => {
      if (session !== generation || target !== store) throw new Error("Operación cancelada");
      target.commit(migrated);
      clearLastExport();
    }, target);
    if (generation !== session || target !== store) return;
    // A backup without a profile keeps the name already known for this user.
    const renamed = syncProfileName(opened.vault.profile, pid);
    if (pid === MAIN_ID && opened.vault.profile) {
      // On a collision the index name wins, so the cache never adopts the colliding one.
      const kept = renamed ? opened.vault.profile : { version: 1, username: loadProfiles(localStorage).profiles.find((p) => p.id === pid)?.name };
      if (kept.username) cacheProfile(localStorage, kept);
    }
    lockVault(renamed ? "Copia verificada y restaurada. Abre tu bóveda." : "Copia restaurada. El nombre de la copia ya lo usa otro usuario, así que conservamos el nombre actual. Abre tu bóveda.");
  } catch {
    $("#importError").textContent = "No se pudo verificar o guardar la copia. Revisa su clave y el espacio disponible. La bóveda actual no fue reemplazada.";
  } finally { busy = false; $("#importPassword").value = ""; }
}

function renderProfile() {
  const profile = state.vault.profile;
  $("#vaultGreeting").textContent = state.demo ? "Demo · datos ficticios" : profile ? `Hola, ${profile.username}` : "Tu espacio privado";
  $("#profileButton").disabled = state.demo;
  if (state.demo) return;
  if (state.profileId === MAIN_ID && !cacheProfile(localStorage, profile)) showToast("La bóveda está abierta, pero no pudimos recordar tu nombre en este equipo.");
  syncProfileName(profile);
}

// Keeps the index name equal to the name stored in the authenticated vault.
// Returns false only when the name collides with another user's (the index name is kept).
function syncProfileName(profile, id = state.profileId) {
  if (!profile) return true;
  try {
    // Skip the write when the index already agrees: it would fire storage events in other windows.
    if (loadProfiles(localStorage).profiles.find((p) => p.id === id)?.name === profile.username) return true;
    renameProfile(localStorage, id, profile.username);
  }
  catch (error) {
    // A missing index entry never blocks the vault; only a duplicate name is reported.
    return !(error instanceof DuplicateNameError);
  }
  return true;
}

function showProfileDialog() {
  if (!state.key || state.demo || busy) return;
  $("#profileForm").reset();
  $("#profileUsername").value = state.vault.profile?.username || "";
  $("#profileError").textContent = "";
  $("#profileDescription").textContent = state.vault.profile ? "Puedes cambiar el nombre de tu perfil local. Tu clave maestra y tus contraseñas se conservan." : "Tu bóveda ya está abierta. Elige cómo quieres que te saludemos; tus contraseñas actuales se conservan.";
  $("#profileDialog").showModal();
  $("#profileUsername").focus();
}

// Another window may have deleted the selected user: never leave first-access open for a dead id.
function dropStaleProfile() {
  if (busy || state.adding) return false;
  try {
    const { profiles } = loadProfiles(localStorage);
    if (profiles.some((p) => p.id === state.profileId) || store.read() !== null) return false;
    if (state.profileId === MAIN_ID && profiles.length === 0) return false;
    return selectProfile(profiles[0]?.id ?? MAIN_ID);
  } catch { return false; }
}

function deleteProfileName() {
  try { const found = loadProfiles(localStorage).profiles.find((p) => p.id === state.profileId); if (found) return found.name; } catch { /* Falls back to the cached name. */ }
  return activeProfileName() ?? "";
}

function showDeleteProfileDialog() {
  if (busy || state.demo || state.adding) return;
  const name = deleteProfileName();
  const open = Boolean(state.key);
  $("#profileDialog").close();
  $("#deleteProfileDialog").dataset.expectedName = name;
  $("#deleteProfileDialog").dataset.expectedId = state.profileId;
  $("#deleteProfileTitle").textContent = name ? `Eliminar a ${name}` : "Eliminar este usuario";
  $("#deleteProfileMessage").textContent = `Se borrarán de este equipo la bóveda cifrada, la copia anterior y los ajustes de este usuario. No se puede deshacer y no podemos recuperar tu clave maestra.${open ? " Antes de continuar, exporta una copia cifrada si quieres conservar tus contraseñas." : ""} Los demás usuarios no se tocan.`;
  $("#deleteProfileConfirmName").value = "";
  $("#deleteProfileError").textContent = "";
  $("#deleteProfileConfirm").disabled = true;
  $("#deleteProfileDialog").showModal();
  $("#deleteProfileConfirmName").focus();
}

function updateDeleteConfirm() {
  const expected = $("#deleteProfileDialog").dataset.expectedName ?? "";
  $("#deleteProfileConfirm").disabled = busy || !expected || $("#deleteProfileConfirmName").value !== expected;
}

async function confirmDeleteProfile(event) {
  event.preventDefault();
  const dialog = $("#deleteProfileDialog");
  const expected = dialog.dataset.expectedName ?? "";
  if (busy || !expected || $("#deleteProfileConfirmName").value !== expected) return;
  const id = dialog.dataset.expectedId;
  if (!id || id !== state.profileId) { dialog.close(); return; }
  const keys = profileKeys(id);
  // Lock first: it bumps the session so no in-flight save can recreate the vault.
  if (state.key || state.demo) lockVault();
  busy = true;
  try {
    await withStorageLock(() => removeProfile(localStorage, id), { storageKey: keys.vault });
  } catch (error) {
    busy = false;
    $("#deleteProfileError").textContent = error?.message || "No se pudo eliminar el usuario.";
    updateDeleteConfirm();
    return;
  }
  busy = false;
  dialog.close();
  let next = MAIN_ID;
  try { next = loadProfiles(localStorage).profiles[0]?.id ?? MAIN_ID; } catch { /* Falls back to first access. */ }
  resetAuthForm();
  elements.authError.textContent = "";
  selectProfile(next);
  showToast("Usuario eliminado.");
  (elements.masterPassword.offsetParent !== null ? elements.masterPassword : $("#authUsername")).focus();
}

async function saveProfile(event) {
  event.preventDefault();
  if (!state.key || state.demo || busy) return;
  try {
    const profile = { version: 1, username: normalizeUsername($("#profileUsername").value) };
    const clash = loadProfiles(localStorage).profiles.some((p) => p.id !== state.profileId && p.name.toLowerCase() === profile.username.toLowerCase());
    if (clash) throw new Error("Ya existe un usuario con ese nombre.");
    await persistVault({ ...state.vault, profile });
    renderProfile();
    $("#profileDialog").close();
    $("#profileForm").reset();
    showToast("Perfil guardado. La próxima vez solo necesitarás tu clave maestra.");
  } catch (error) { $("#profileError").textContent = error.message; }
}

function startDemo() {
  if (busy) return;
  state.adding = false;
  state.demo = true;
  state.vault = { version: 1, entries: [
    { id: "demo-1", site: "Correo de ejemplo", username: "ana@example.invalid", category: "Personal", password: "Ejemplo-No-Es-Un-Secreto-123!", notes: "Datos ficticios", favorite: true, updatedAt: new Date().toISOString() },
    { id: "demo-2", site: "Trabajo de ejemplo", username: "demo@example.invalid", category: "Trabajo", password: "Solo-Para-Probar-456!", notes: "Datos ficticios", favorite: false, updatedAt: new Date().toISOString() },
  ] };
  $(".privacy-pill").textContent = "DEMO · Solo datos ficticios";
  unlockUi();
  showToast("Demo de lectura: no introduzcas contraseñas reales.");
}

let toastTimer;
// Sustituye a confirm() del sistema: mismo aspecto que el resto de la app y texto específico en cada acción.
function confirmAction({ title, message, confirmText = "Confirmar", danger = false }) {
  const dialog = $("#confirmDialog");
  $("#confirmTitle").textContent = title;
  $("#confirmMessage").textContent = message;
  const ok = $("#confirmOk");
  ok.textContent = confirmText;
  ok.classList.toggle("danger-button", danger);
  return new Promise((resolve) => {
    const finish = (value) => { dialog.removeEventListener("close", onClose); ok.onclick = null; $("#confirmCancel").onclick = null; if (dialog.open) dialog.close(); resolve(value); };
    const onClose = () => finish(false);
    ok.onclick = () => finish(true);
    $("#confirmCancel").onclick = () => finish(false);
    dialog.addEventListener("close", onClose);
    dialog.showModal();
    $("#confirmCancel").focus();
  });
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elements.toast.classList.remove("show"), 2600);
}

function bindEvents() {
  $("#settingsButton").addEventListener("click", showSettings);
  $("#settingsForm").addEventListener("submit", saveSettings);
  $("#cancelSettings").addEventListener("click", () => $("#settingsDialog").close());
  $("#healthButton").addEventListener("click", showHealth);
  $("#closeHealth").addEventListener("click", () => $("#healthDialog").close());
  $("#doneHealth").addEventListener("click", () => $("#healthDialog").close());
  for (const tab of HEALTH_TABS) {
    $(`#healthTab${tab}`).addEventListener("click", () => selectHealthTab(tab));
    $(`#healthTab${tab}`).addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      selectHealthTab(HEALTH_TABS[(HEALTH_TABS.indexOf(tab) + step + HEALTH_TABS.length) % HEALTH_TABS.length], true);
    });
  }
  $("#healthDialog").addEventListener("close", () => { if (state.key && !elements.entryDialog.open) $("#healthButton").focus(); clearHealth(); });
  $("#changeKeyButton").addEventListener("click", showChangeKey);
  $("#changeKeyForm").addEventListener("submit", saveChangeKey);
  $("#nextKey").addEventListener("input", updateChangeKeyPolicy);
  $("#cancelChangeKey").addEventListener("click", () => { $("#changeKeyDialog").close(); resetChangeKeyDialog(); });
  $("#changeKeyDialog").addEventListener("close", () => {
    if (!$("#changeKeyDialog").open) resetChangeKeyDialog();
  });
  $("#rekeyExport").addEventListener("click", () => { if (state.key && !busy) exportVault(); });
  $("#rekeyDeletePrevious").addEventListener("click", deleteRekeyBackup);
  $("#helpButton").addEventListener("click", () => $("#helpDialog").showModal());
  $("#closeHelp").addEventListener("click", () => $("#helpDialog").close());
  $$("[data-page-step]").forEach((button) => button.addEventListener("click", () => {
    if (button.disabled || (!state.key && !state.demo)) return;
    state.page += Number(button.dataset.pageStep);
    renderEntries();
    elements.entryList.focus({ preventScroll: true });
    elements.entryList.scrollIntoView({ block: "start", behavior: "auto" });
  }));
  $("#profileButton").addEventListener("click", showProfileDialog);
  $("#profileForm").addEventListener("submit", saveProfile);
  $("#cancelProfile").addEventListener("click", () => $("#profileDialog").close());
  $("#profileDialog").addEventListener("close", () => $("#profileForm").reset());
  $("#profileDeleteButton").addEventListener("click", showDeleteProfileDialog);
  $("#deleteProfileButton").addEventListener("click", showDeleteProfileDialog);
  $("#deleteProfileConfirmName").addEventListener("input", updateDeleteConfirm);
  $("#deleteProfileForm").addEventListener("submit", confirmDeleteProfile);
  $("#deleteProfileCancel").addEventListener("click", () => $("#deleteProfileDialog").close());
  $("#deleteProfileDialog").addEventListener("close", () => { $("#deleteProfileConfirmName").value = ""; $("#deleteProfileError").textContent = ""; $("#deleteProfileConfirm").disabled = true; delete $("#deleteProfileDialog").dataset.expectedName; delete $("#deleteProfileDialog").dataset.expectedId; });
  setupUpdater();
  $("#csvImportButton").addEventListener("click", () => { importIntent = "other"; elements.importFile.accept = ".csv,.json,text/csv,application/json"; elements.importFile.click(); });
  $("#csvForm").addEventListener("submit", confirmCsv);
  $("#csvDialog").addEventListener("close", () => {
    // A queued close from a previous import must not erase a newly opened one.
    if (!$("#csvDialog").open) clearCsv();
  });
  $("#cancelCsv").addEventListener("click", () => { $("#csvDialog").close(); clearCsv(); });
  $("#previousBackupButton").addEventListener("click", () => {
    try {
      const raw = localStorage.getItem(store.backupKey);
      if (!raw) { showToast("Todavía no existe una copia anterior."); return; }
      downloadEnvelope(validateEnvelope(JSON.parse(raw)), "anterior");
    } catch { showToast("No se puede leer la copia anterior."); }
  });
  $("#demoButton").addEventListener("click", startDemo);
  $("#profilePicker").addEventListener("click", (event) => {
    const button = event.target.closest("button.profile-choice");
    if (button) chooseProfile(button.dataset.profileId);
  });
  $("#addProfileButton").addEventListener("click", startAddProfile);
  $("#cancelAddProfile").addEventListener("click", cancelAddProfile);
  $("#restoreButton").addEventListener("click", () => { $("#helpDialog").close(); importIntent = "restore"; elements.importFile.accept = ".json,application/json"; elements.importFile.click(); });
  $("#importForm").addEventListener("submit", confirmImport);
  $("#cancelImport").addEventListener("click", () => { pendingImport = null; $("#importForm").reset(); $("#importDialog").close(); });
  $("#importDialog").addEventListener("close", () => { pendingImport = null; $("#importForm").reset(); });
  elements.entryDialog.addEventListener("close", () => elements.entryForm.reset());
  elements.generatorDialog.addEventListener("close", () => { elements.generatedPassword.textContent = ""; });
  window.addEventListener("storage", (event) => {
    if (event.key === store.storageKey || event.key === null) lockVault("La bóveda cambió en otra ventana. Vuelve a abrirla.");
    else if ((event.key === PROFILE_KEY || event.key === PROFILES_KEY) && !state.key && !state.demo) {
      if (!dropStaleProfile()) configureAuth();
    }
    else if (event.key === activeKeys().lastExport) updateExportReminder();
  });
  elements.authForm.addEventListener("submit", handleAuth);
  elements.masterPassword.addEventListener("input", () => { clearSuggestion(); updateAuthPolicy(); });
  $("#suggestPassphrase").addEventListener("click", suggestPassphrase);
  $("#suggestionAck").addEventListener("change", updateAuthPolicy);
  $("#authUsername").addEventListener("input", updateAuthPolicy);
  elements.lockButton.addEventListener("click", () => lockVault());
  $("#switchUserButton").addEventListener("click", () => lockVault("Elige con quién entrar"));
  $$("[data-reveal]").forEach((button) => button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.reveal);
    input.type = input.type === "password" ? "text" : "password";
  }));
  $$("[data-view]").forEach((button) => button.addEventListener("click", () => setFilter(button.dataset.view)));
  $("#newEntryButton").addEventListener("click", () => openEntryDialog());
  $("#emptyNewButton").addEventListener("click", () => openEntryDialog());
  elements.entryForm.addEventListener("submit", saveEntry);
  elements.entryPassword.addEventListener("input", () => {
    elements.entryStrengthLabel.textContent = describeEntryPassword(elements.entryPassword.value);
  });
  elements.searchInput.addEventListener("input", () => { state.page = 1; renderEntries(); });
  $("#openGeneratorButton").addEventListener("click", openGenerator);
  $("#regenerateButton").addEventListener("click", refreshGeneratedPassword);
  $("#copyGeneratedButton").addEventListener("click", () => copySecret(elements.generatedPassword.textContent));
  $("#useGeneratedButton").addEventListener("click", (event) => {
    event.preventDefault();
    const password = elements.generatedPassword.textContent;
    elements.generatorDialog.close();
    openEntryDialog();
    elements.entryPassword.value = password;
    elements.entryStrengthLabel.textContent = describeEntryPassword(password);
  });
  $("#passphraseWords").addEventListener("input", () => { $("#wordsValue").textContent = $("#passphraseWords").value; refreshGeneratedPassword(); });
  $("#passphraseSeparator").addEventListener("change", refreshGeneratedPassword);
  elements.passwordLength.addEventListener("input", () => { elements.lengthValue.textContent = elements.passwordLength.value; refreshGeneratedPassword(); });
  $$(".option-grid input").forEach((input) => input.addEventListener("change", refreshGeneratedPassword));
  $("#exportButton").addEventListener("click", exportVault);
  $("#backupReminderExport").addEventListener("click", exportVault);
  $("#appVersionLine").textContent = `ClaveLocal ${APP_VERSION} · experimental, sin auditoría independiente.`;
  $("#updateCurrentVersion").textContent = `Versión instalada: ${APP_VERSION}`;
  $("#menuToggle").addEventListener("click", () => {
    const open = $("#sidebarFooter").classList.toggle("open");
    $("#menuToggle").setAttribute("aria-expanded", String(open));
  });
  $("#dismissFirstSteps").addEventListener("click", () => { setFlag(activeKeys().dismissed); renderFirstSteps(); });
  $("#importButton").addEventListener("click", () => { importIntent = "restore"; elements.importFile.accept = ".json,application/json"; elements.importFile.click(); });
  elements.importFile.addEventListener("change", () => importVault(elements.importFile.files[0]));
  for (const name of ["pointerdown", "keydown"]) document.addEventListener(name, resetInactivityTimer, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      void clipboardCleaner.wipeIfUnchanged();
      updateExportReminder();
    }
    if (document.hidden && busy && !state.key) lockVault("Bóveda bloqueada al salir de la ventana");
    else lockPolicy.visibility(document.hidden);
  });
  window.addEventListener("pagehide", () => lockVault("Bóveda bloqueada al cerrar"));
}

function setupUpdater() {
  const invoke = window.__TAURI__?.core?.invoke;
  if (!invoke || document.documentElement.dataset.mode === "demo") return;
  const trigger = $("#checkUpdatesButton");
  const dialog = $("#updateDialog");
  const status = $("#updateStatus");
  const options = $("#updateInstallOptions");
  const changes = $("#updateChanges");
  const notes = $("#updateNotes");
  const backup = $("#updateBackupAck");
  const exportButton = $("#updateExportButton");
  const install = $("#installUpdateButton");
  const retry = $("#retryUpdateButton");
  const close = $("#closeUpdateButton");

  function showUpdateState(phase, message, releaseNotes = "") {
    const available = phase === "available";
    status.textContent = message;
    options.hidden = !available;
    changes.hidden = !releaseNotes;
    changes.open = false;
    notes.textContent = releaseNotes;
    backup.checked = false;
    exportButton.hidden = !state.key || state.demo;
    install.hidden = !available;
    install.disabled = true;
    retry.hidden = phase !== "error";
    close.disabled = phase === "installing";
  }

  async function check() {
    if (busy || updateInProgress) { showToast("Termina la operación actual antes de buscar actualizaciones."); return; }
    updateInProgress = true;
    showUpdateState("checking", "Buscando actualizaciones…");
    if (!dialog.open) dialog.showModal();
    else close.focus();
    try {
      const update = await invoke("check_update");
      if (update) showUpdateState("available", `Versión ${update.version} disponible`, update.notes || "");
      else showUpdateState("current", "ClaveLocal está al día.");
    } catch (error) { showUpdateState("error", String(error)); }
    finally { updateInProgress = false; }
  }

  trigger.hidden = false;
  trigger.addEventListener("click", check);
  retry.addEventListener("click", check);
  exportButton.addEventListener("click", exportVault);
  backup.addEventListener("change", () => { install.disabled = !backup.checked; });
  dialog.addEventListener("cancel", (event) => { if (close.disabled) event.preventDefault(); });
  install.addEventListener("click", async () => {
    if (busy || updateInProgress || !dialog.open || options.hidden || !backup.checked) return;
    updateInProgress = true;
    lockVault("Bóveda bloqueada para actualizar");
    showUpdateState("installing", "Descargando y verificando la firma…");
    status.focus();
    try {
      await invoke("install_update");
      showUpdateState("installed", "Actualización instalada. Reiniciando ClaveLocal…");
    } catch (error) { showUpdateState("error", String(error)); }
    finally { updateInProgress = false; }
  });
}

bindEvents();
{
  let initial = MAIN_ID;
  try { const { profiles, lastId } = loadProfiles(localStorage); initial = lastId ?? profiles[0]?.id ?? MAIN_ID; }
  catch { /* Without a usable index the legacy main vault is opened. */ }
  selectProfile(initial);
}
// The hosted demo is a separate build: no real vault entry or import is offered.
if (document.documentElement.dataset.mode === "demo") {
  elements.authForm.hidden = true;
  $("#restoreButton").hidden = true;
  $("#previousBackupButton").hidden = true;
  $("#authDescription").textContent = "Explora ClaveLocal con datos ficticios. Para guardar contraseñas, descarga la aplicación de Windows.";
  $("#authTitle").textContent = "Prueba ClaveLocal";
  elements.entryForm.querySelectorAll("input, textarea, select").forEach((input) => { input.disabled = true; });
  $("#newEntryButton").disabled = true;
  $("#emptyNewButton").disabled = true;
  $("#saveEntryButton").disabled = true;
  $("#importButton").disabled = true;
  $("#csvImportButton").disabled = true;
  $("#healthButton").disabled = true;
  $("#exportButton").disabled = true;
  $("#useGeneratedButton").disabled = true;
}
