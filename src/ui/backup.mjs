// Encrypted copy download and the export reminder.
import { FORMAT_V2, validateEnvelope } from "../core/vault.mjs";
import { state, $, activeKeys, ctx } from "./context.mjs";
import { showToast } from "./dialogs.mjs";

const EXPORT_REMINDER_MS = 30 * 24 * 60 * 60 * 1000;

export function clearLastExport() {
  const keys = activeKeys();
  for (const key of [keys.lastExport, keys.lockReviewed, keys.healthReviewed, keys.dismissed]) {
    try { localStorage.removeItem(key); }
    catch { /* Reminder metadata is best effort. */ }
  }
}

export function updateExportReminder() {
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

export function exportVault() {
  if (state.demo) { showToast("La demo no contiene una bóveda para exportar."); return; }
  if (!state.key || ctx.busy) return;
  try {
    const stored = validateEnvelope(JSON.parse(localStorage.getItem(ctx.store.storageKey)));
    downloadEnvelope(stored);
    if (stored.format === FORMAT_V2) showToast("Copia cifrada solicitada. Usa el formato nuevo: solo ClaveLocal 0.8.0 o posterior puede abrirla.");
  } catch { showToast("No se pudo solicitar la descarga de la copia cifrada."); return; }
  try { localStorage.setItem(activeKeys().lastExport, new Date().toISOString()); }
  catch { /* The requested download can still complete. */ }
  updateExportReminder();
}

export function downloadEnvelope(stored, suffix = "copia") {
  const blob = new Blob([JSON.stringify(stored, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `clavelocal-${suffix}-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Descarga de copia cifrada solicitada");
}
