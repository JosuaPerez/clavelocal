// Lock settings, master key change and the previous local copy after a rekey.
import { rekeySession, RekeyVerificationError } from "./session.mjs";
import { DEFAULT_SETTINGS, validateSettings } from "./settings.mjs";
import { renderMasterAssessment, updateAuthPolicy } from "./ui-auth.mjs";
import { clearLastExport, updateExportReminder } from "./ui-backup.mjs";
import { state, $, activeKeys, withStorageLock, persistVault, ctx } from "./ui-context.mjs";
import { confirmAction, showToast } from "./ui-dialogs.mjs";
import { setFlag, renderFirstSteps } from "./ui-firststeps.mjs";
import { lockPolicy, lockVault } from "./ui-session.mjs";

let rekeyPrevious = null;

export function showSettings() {
  if (!state.key || state.demo || ctx.busy) return;
  const settings = state.vault.settings || DEFAULT_SETTINGS;
  $("#idleMinutes").value = String(settings.idleMinutes);
  $("#hiddenSeconds").value = String(settings.hiddenSeconds);
  $("#settingsError").textContent = "";
  $("#settingsDialog").showModal();
  $("#idleMinutes").focus();
  setFlag(activeKeys().lockReviewed);
  renderFirstSteps();
}

export async function saveSettings(event) {
  event.preventDefault();
  if (!state.key || state.demo || ctx.busy) return;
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

export function updateChangeKeyPolicy() {
  const assessment = renderMasterAssessment(
    $("#changeKeyAssessment"), $("#nextKey").value, state.vault.profile?.username,
  );
  $("#saveChangeKey").disabled = ctx.busy || assessment.blocked;
  return assessment;
}

export function resetChangeKeyDialog() {
  $("#changeKeyForm").reset();
  $("#changeKeyFields").disabled = false;
  $("#changeKeyError").textContent = "";
  $("#changeKeyAssessment").textContent = "";
  $("#saveChangeKey").disabled = true;
  for (const id of ["currentKey", "nextKey", "confirmKey"]) document.getElementById(id).type = "password";
}

export function showChangeKey() {
  if (!state.key || state.demo || ctx.busy) return;
  resetChangeKeyDialog();
  updateChangeKeyPolicy();
  $("#changeKeyDialog").showModal();
  $("#currentKey").focus();
}

export async function saveChangeKey(event) {
  event.preventDefault();
  const dialog = $("#changeKeyDialog");
  if (!state.key || state.demo || ctx.busy || !dialog.open) return;
  const errorText = $("#changeKeyError");
  errorText.textContent = "";
  const assessment = updateChangeKeyPolicy();
  if (assessment.blocked) { errorText.textContent = assessment.reasons.join(" "); return; }
  const current = $("#currentKey").value;
  const next = $("#nextKey").value;
  if (next !== $("#confirmKey").value) { errorText.textContent = "Las claves nuevas no coinciden."; return; }

  ctx.busy = true;
  $("#changeKeyFields").disabled = true;
  $("#saveChangeKey").disabled = true;
  const generation = ctx.session;
  const target = ctx.store;
  const isUnlocked = () => generation === ctx.session && Boolean(state.key) && target === ctx.store;
  try {
    await withStorageLock(() => rekeySession(target, {
      current, next, vault: state.vault,
      isCurrent: () => isUnlocked() && dialog.open,
      onCommit: ({ keys, previous }) => {
        state.keys = keys;
        state.key = keys.key;
        rekeyPrevious = previous;
        clearLastExport();
      },
    }));
    if (!isUnlocked()) return;
    dialog.close();
    resetChangeKeyDialog();
    showRekeyRecovery(rekeyPrevious);
    showToast("Clave maestra cambiada.");
  } catch (error) {
    if (!isUnlocked()) return;
    if (error instanceof RekeyVerificationError) lockVault(error.message);
    else if (dialog.open) errorText.textContent = error.message;
  } finally {
    ctx.busy = false;
    $("#changeKeyFields").disabled = false;
    if (dialog.open) updateChangeKeyPolicy();
    if (!state.key) updateAuthPolicy();
  }
}

export async function deleteRekeyBackup() {
  if (!state.key || ctx.busy || rekeyPrevious === null) return;
  const previous = rekeyPrevious;
  const generation = ctx.session;
  const target = ctx.store;
  if (!(await confirmAction({ title: "Eliminar la copia anterior", message: "Es irreversible. Los archivos exportados fuera de ClaveLocal se conservan.", confirmText: "Eliminar copia local", danger: true }))) return;
  if (generation !== ctx.session || ctx.busy) return;
  try {
    await withStorageLock(() => {
      if (generation !== ctx.session || !state.key || ctx.busy || target !== ctx.store) return;
      target.removePreviousBackup(previous);
      rekeyPrevious = null;
      $("#rekeyDeletePrevious").disabled = true;
      $("#rekeyRecoveryStatus").textContent = "Copia anterior local eliminada.";
    });
  } catch (error) {
    if (generation === ctx.session && state.key) $("#rekeyRecoveryStatus").textContent = error.message;
  }
}

// Hides the post-rekey panel and forgets the previous copy it offered to delete.
// Shows the post-rekey panel; also used after opening with the recovery key, with an extra note.
export function showRekeyRecovery(previous, note = "") {
  rekeyPrevious = previous;
  $("#rekeyRecoveryStatus").textContent = "";
  $("#rekeyRecoveryNote").textContent = note;
  $("#rekeyRecoveryNote").hidden = !note;
  $("#rekeyRecovery").hidden = false;
  updateExportReminder();
  $("#rekeyDeletePrevious").disabled = rekeyPrevious === null;
  $("#rekeyRecoveryTitle").focus();
}

export function resetRekeyRecovery() {
  rekeyPrevious = null;
  $("#rekeyRecovery").hidden = true;
  $("#rekeyDeletePrevious").disabled = true;
  $("#rekeyRecoveryStatus").textContent = "";
  $("#rekeyRecoveryNote").textContent = "";
  $("#rekeyRecoveryNote").hidden = true;
}
