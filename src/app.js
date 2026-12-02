"use strict";

// Entry point: wires every UI module to its controls and opens the last used profile.
import { PROFILE_KEY } from "./core/profile.mjs";
import { PROFILES_KEY, MAIN_ID, loadProfiles } from "./core/profiles.mjs";
import { describeEntryPassword } from "./core/strength.mjs";
import { validateEnvelope } from "./core/vault.mjs";
import { APP_VERSION } from "./core/version.mjs";
import { chooseProfile, startAddProfile, cancelAddProfile, configureAuth, clearSuggestion, suggestPassphrase, updateAuthPolicy, handleAuth } from "./ui/auth.mjs";
import { updateExportReminder, exportVault, downloadEnvelope } from "./ui/backup.mjs";
import { state, $, $$, elements, activeKeys, ctx } from "./ui/context.mjs";
import { showToast } from "./ui/dialogs.mjs";
import { renderEntries, setFilter, openEntryDialog, saveEntry, clipboardCleaner, copySecret } from "./ui/entries.mjs";
import { setFlag, renderFirstSteps } from "./ui/firststeps.mjs";
import { refreshGeneratedPassword, openGenerator } from "./ui/generator.mjs";
import { clearHealth, HEALTH_TABS, selectHealthTab, showHealth } from "./ui/health.mjs";
import { importVault, clearCsv, confirmCsv, confirmImport, resetPendingImport, chooseImportFile } from "./ui/import.mjs";
import { showProfileDialog, showDeleteProfileDialog, updateDeleteConfirm, confirmDeleteProfile, saveProfile } from "./ui/profiles.mjs";
import { showSettings, saveSettings, updateChangeKeyPolicy, resetChangeKeyDialog, showChangeKey, saveChangeKey, deleteRekeyBackup } from "./ui/security.mjs";
import { lockPolicy, selectProfile, lockVault, resetInactivityTimer, startDemo, dropStaleProfile } from "./ui/session.mjs";
import { setupUpdater } from "./ui/updater.mjs";
import { bindRecoveryEvents } from "./ui/recovery.mjs";
import { bindForgotEvents } from "./ui/forgot.mjs";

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
  $("#rekeyExport").addEventListener("click", () => { if (state.key && !ctx.busy) exportVault(); });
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
  bindRecoveryEvents();
  bindForgotEvents();
  $("#csvImportButton").addEventListener("click", () => chooseImportFile("other"));
  $("#csvForm").addEventListener("submit", confirmCsv);
  $("#csvDialog").addEventListener("close", () => {
    // A queued close from a previous import must not erase a newly opened one.
    if (!$("#csvDialog").open) clearCsv();
  });
  $("#cancelCsv").addEventListener("click", () => { $("#csvDialog").close(); clearCsv(); });
  $("#previousBackupButton").addEventListener("click", () => {
    try {
      const raw = localStorage.getItem(ctx.store.backupKey);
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
  $("#restoreButton").addEventListener("click", () => { $("#helpDialog").close(); chooseImportFile("restore"); });
  $("#importForm").addEventListener("submit", confirmImport);
  $("#cancelImport").addEventListener("click", () => { resetPendingImport(); $("#importForm").reset(); $("#importDialog").close(); });
  $("#importDialog").addEventListener("close", () => { resetPendingImport(); $("#importForm").reset(); });
  elements.entryDialog.addEventListener("close", () => elements.entryForm.reset());
  elements.generatorDialog.addEventListener("close", () => { elements.generatedPassword.textContent = ""; });
  window.addEventListener("storage", (event) => {
    if (event.key === ctx.store.storageKey || event.key === null) lockVault("La bóveda cambió en otra ventana. Vuelve a abrirla.");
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
  $$("[data-reveal]").forEach((button) => {
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      const input = document.getElementById(button.dataset.reveal);
      const showing = input.type === "password";
      input.type = showing ? "text" : "password";
      button.setAttribute("aria-pressed", String(showing));
      const base = button.getAttribute("aria-label") || "Mostrar";
      button.setAttribute("aria-label", base.replace(/^Ocultar/, "Mostrar").replace(/^Mostrar( u ocultar)?/, showing ? "Ocultar" : "Mostrar"));
    });
  });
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
  $("#importButton").addEventListener("click", () => chooseImportFile("restore"));
  elements.importFile.addEventListener("change", () => importVault(elements.importFile.files[0]));
  for (const name of ["pointerdown", "keydown"]) document.addEventListener(name, resetInactivityTimer, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      void clipboardCleaner.wipeIfUnchanged();
      updateExportReminder();
    }
    if (document.hidden && ctx.busy && !state.key) lockVault("Bóveda bloqueada al salir de la ventana");
    else lockPolicy.visibility(document.hidden);
  });
  window.addEventListener("pagehide", () => lockVault("Bóveda bloqueada al cerrar"));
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
// Every control is wired: tests (and anything else) can rely on this marker.
document.documentElement.dataset.ready = "1";
