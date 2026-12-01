// «Mi perfil»: rename, keep the index in sync and delete a user.
import { normalizeUsername, cacheProfile } from "./profile.mjs";
import { DuplicateNameError, MAIN_ID, profileKeys, loadProfiles, renameProfile, removeProfile } from "./profiles.mjs";
import { resetAuthForm } from "./ui-auth.mjs";
import { state, $, elements, withStorageLock, persistVault, ctx } from "./ui-context.mjs";
import { showToast } from "./ui-dialogs.mjs";
import { selectProfile, activeProfileName, lockVault } from "./ui-session.mjs";

export function renderProfile() {
  const profile = state.vault.profile;
  $("#vaultGreeting").textContent = state.demo ? "Demo · datos ficticios" : profile ? `Hola, ${profile.username}` : "Tu espacio privado";
  $("#profileButton").disabled = state.demo;
  if (state.demo) return;
  if (state.profileId === MAIN_ID && !cacheProfile(localStorage, profile)) showToast("La bóveda está abierta, pero no pudimos recordar tu nombre en este equipo.");
  syncProfileName(profile);
}

// Keeps the index name equal to the name stored in the authenticated vault.
// Returns false only when the name collides with another user's (the index name is kept).
export function syncProfileName(profile, id = state.profileId) {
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

export function showProfileDialog() {
  if (!state.key || state.demo || ctx.busy) return;
  $("#profileForm").reset();
  $("#profileUsername").value = state.vault.profile?.username || "";
  $("#profileError").textContent = "";
  $("#profileDescription").textContent = state.vault.profile ? "Puedes cambiar el nombre de tu perfil local. Tu clave maestra y tus contraseñas se conservan." : "Tu bóveda ya está abierta. Elige cómo quieres que te saludemos; tus contraseñas actuales se conservan.";
  $("#profileDialog").showModal();
  $("#profileUsername").focus();
}

function deleteProfileName() {
  try { const found = loadProfiles(localStorage).profiles.find((p) => p.id === state.profileId); if (found) return found.name; } catch { /* Falls back to the cached name. */ }
  return activeProfileName() ?? "";
}

export function showDeleteProfileDialog() {
  if (ctx.busy || state.demo || state.adding) return;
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

export function updateDeleteConfirm() {
  const expected = $("#deleteProfileDialog").dataset.expectedName ?? "";
  $("#deleteProfileConfirm").disabled = ctx.busy || !expected || $("#deleteProfileConfirmName").value !== expected;
}

export async function confirmDeleteProfile(event) {
  event.preventDefault();
  const dialog = $("#deleteProfileDialog");
  const expected = dialog.dataset.expectedName ?? "";
  if (ctx.busy || !expected || $("#deleteProfileConfirmName").value !== expected) return;
  const id = dialog.dataset.expectedId;
  if (!id || id !== state.profileId) { dialog.close(); return; }
  const keys = profileKeys(id);
  // Lock first: it bumps the session so no in-flight save can recreate the vault.
  if (state.key || state.demo) lockVault();
  ctx.busy = true;
  try {
    await withStorageLock(() => removeProfile(localStorage, id), { storageKey: keys.vault });
  } catch (error) {
    ctx.busy = false;
    $("#deleteProfileError").textContent = error?.message || "No se pudo eliminar el usuario.";
    updateDeleteConfirm();
    return;
  }
  ctx.busy = false;
  dialog.close();
  let next = MAIN_ID;
  try { next = loadProfiles(localStorage).profiles[0]?.id ?? MAIN_ID; } catch { /* Falls back to first access. */ }
  resetAuthForm();
  elements.authError.textContent = "";
  selectProfile(next);
  showToast("Usuario eliminado.");
  (elements.masterPassword.offsetParent !== null ? elements.masterPassword : $("#authUsername")).focus();
}

export async function saveProfile(event) {
  event.preventDefault();
  if (!state.key || state.demo || ctx.busy) return;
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
