// Desktop update dialog (Tauri only).
import { exportVault } from "./ui-backup.mjs";
import { state, $, ctx } from "./ui-context.mjs";
import { showToast } from "./ui-dialogs.mjs";
import { lockVault } from "./ui-session.mjs";

let updateInProgress = false;

export function setupUpdater() {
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
    if (ctx.busy || updateInProgress) { showToast("Termina la operación actual antes de buscar actualizaciones."); return; }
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
    if (ctx.busy || updateInProgress || !dialog.open || options.hidden || !backup.checked) return;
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
