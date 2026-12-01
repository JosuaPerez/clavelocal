// Active profile selection, unlocking, locking and the demo session.
import { readCachedProfile } from "./profile.mjs";
import { MAIN_ID, profileKeys, loadProfiles, addProfile, renameProfile, setLastProfile } from "./profiles.mjs";
import { createLockPolicy, DEFAULT_SETTINGS } from "./settings.mjs";
import { VaultStore } from "./vault.mjs";
import { configureAuth, resetAuthForm } from "./ui-auth.mjs";
import { updateExportReminder } from "./ui-backup.mjs";
import { state, $, elements, ctx } from "./ui-context.mjs";
import { showToast } from "./ui-dialogs.mjs";
import { renderEntries } from "./ui-entries.mjs";
import { clearHealth } from "./ui-health.mjs";
import { resetImports } from "./ui-import.mjs";
import { renderProfile } from "./ui-profiles.mjs";
import { resetChangeKeyDialog, resetRekeyRecovery } from "./ui-security.mjs";
import { pruneV1Backup, resetRecovery } from "./ui-recovery.mjs";
import { resetForgot } from "./ui-forgot.mjs";

export const lockPolicy = createLockPolicy({ lock: (message) => lockVault(message) });

// Refuses while an operation is in flight; otherwise locks first so a session never outlives its vault.
export function selectProfile(id) {
  const keys = profileKeys(id);
  if (ctx.busy) return false;
  if (state.key || state.demo) lockVault();
  ctx.store = new VaultStore(localStorage, keys.vault);
  state.profileId = id;
  state.adding = false;
  try { if (loadProfiles(localStorage).profiles.some((p) => p.id === id)) setLastProfile(localStorage, id); }
  catch { /* Remembering the last profile is best effort. */ }
  configureAuth();
  return true;
}

// The greeting of the main profile keeps using the legacy cache; other profiles use the index.
export function activeProfileName() {
  if (state.profileId === MAIN_ID) return readCachedProfile(localStorage)?.username ?? null;
  try { return loadProfiles(localStorage).profiles.find((p) => p.id === state.profileId)?.name ?? null; }
  catch { return null; }
}

// Called once a brand new vault exists. Never adopts a vault that was already there.
export function registerNewProfile(username) {
  try {
    const { profiles } = loadProfiles(localStorage);
    if (profiles.some((p) => p.id === state.profileId)) renameProfile(localStorage, state.profileId, username);
    else if (profiles.length === 0 && state.profileId === MAIN_ID) addProfile(localStorage, username);
    setLastProfile(localStorage, state.profileId);
  } catch { /* The index is rebuilt from the vaults on the next load. */ }
}

export function unlockUi() {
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
  $("#recoveryButton").disabled = state.demo;
  pruneV1Backup();
  $("#healthButton").disabled = state.demo;
  $("#switchUserButton").disabled = state.demo;
  updateExportReminder();
  lockPolicy.start(state.vault.settings || DEFAULT_SETTINGS, document.hidden);
}

export function lockVault(message = "Bóveda bloqueada") {
  ctx.session += 1;
  state.key = null;
  state.keys = null;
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
  $("#recoveryDialog").close();
  resetRecovery();
  $("#forgotDialog").close();
  resetForgot();
  resetRekeyRecovery();
  elements.entryForm.reset();
  resetAuthForm();
  $("#profileForm").reset();
  $("#profileDialog").close();
  $("#helpDialog").close();
  $("#vaultGreeting").textContent = "Tu espacio privado";
  $("#importForm").reset();
  resetImports();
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

export function resetInactivityTimer() {
  if (!state.key) return;
  lockPolicy.activity();
}

// Another window may have deleted the selected user: never leave first-access open for a dead id.
export function dropStaleProfile() {
  if (ctx.busy || state.adding) return false;
  try {
    const { profiles } = loadProfiles(localStorage);
    if (profiles.some((p) => p.id === state.profileId) || ctx.store.read() !== null) return false;
    if (state.profileId === MAIN_ID && profiles.length === 0) return false;
    return selectProfile(profiles[0]?.id ?? MAIN_ID);
  } catch { return false; }
}

export function startDemo() {
  if (ctx.busy) return;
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
