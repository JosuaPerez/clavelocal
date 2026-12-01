// Recovery key: switch it on, generate another one or switch it off, and the v1 copy kept when migrating.
import { createV2, FORMAT_V1, FORMAT_V2, openEnvelope, validateEnvelope } from "./vault.mjs";
import { formatRecoveryKey, generateRecoveryBytes, normalizeRecoveryKey } from "./recovery-key.mjs";
import { ctx, state, $, activeKeys, withStorageLock } from "./ui-context.mjs";
import { confirmAction, showToast } from "./ui-dialogs.mjs";
import { copySecret } from "./ui-entries.mjs";
import { secureShuffle } from "./ui-generator.mjs";
import { downloadEnvelope, updateExportReminder } from "./ui-backup.mjs";

const V1_BACKUP_MS = 90 * 24 * 60 * 60 * 1000;
const V1_BACKUP_FORMAT = "clavelocal-v1-backup";
// Ready to save once the person proves they wrote the key down. Holds no secret that is not already in the
// shown key: the envelope is ciphertext and the session key is a non-extractable CryptoKey.
let pending = null;

const step = (name) => {
  for (const id of ["Status", "Show", "Confirm"]) $(`#recoveryStep${id}`).hidden = id !== name;
};

function readV1Backup() {
  try {
    const raw = localStorage.getItem(activeKeys().v1Backup);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (value?.format !== V1_BACKUP_FORMAT || Number.isNaN(Date.parse(value.savedAt))) return null;
    return { savedAt: value.savedAt, envelope: validateEnvelope(value.envelope) };
  } catch { return null; }
}

// The unrotated v1 copy is only for going back after migrating; it is dropped after 90 days.
export function pruneV1Backup() {
  if (!state.key || state.demo) return;
  const backup = readV1Backup();
  if (backup && Date.now() - Date.parse(backup.savedAt) > V1_BACKUP_MS) {
    try { localStorage.removeItem(activeKeys().v1Backup); } catch { /* Retried on the next unlock. */ }
  }
}

function renderStatus() {
  const active = state.keys?.format === FORMAT_V2 && state.keys.wraps.some((wrap) => wrap.type === "recovery");
  $("#recoveryStatus").textContent = active
    ? "La clave de recuperación está activa. Si olvidas tu clave maestra, podrás abrir esta bóveda con ella y elegir una nueva."
    : "No tienes clave de recuperación. Si olvidas tu clave maestra, nadie podrá abrir esta bóveda.";
  $("#recoveryGenerate").textContent = active ? "Generar otra clave" : "Generar clave de recuperación";
  $("#recoveryDisable").hidden = !active;
  $("#recoveryExportHint").hidden = active;
  const backup = readV1Backup();
  $("#recoveryV1Backup").hidden = !backup;
  if (backup) {
    const until = new Date(Date.parse(backup.savedAt) + V1_BACKUP_MS).toLocaleDateString("es");
    $("#recoveryV1Text").textContent = `Se guardó la bóveda en el formato anterior para poder volver a una versión antigua. Se abre con la clave maestra que tenías entonces y se borrará el ${until}.`;
  }
}

export function resetRecovery() {
  pending = null;
  $("#recoveryForm").reset();
  $("#recoveryKeyText").textContent = "";
  $("#recoveryKeyFor").textContent = "";
  for (const id of ["recoveryError", "recoveryConfirmError"]) $(`#${id}`).textContent = "";
  document.body.classList.remove("print-recovery");
  step("Status");
}

export function showRecovery() {
  if (!state.key || state.demo || ctx.busy) return;
  resetRecovery();
  pruneV1Backup();
  renderStatus();
  $("#recoveryDialog").showModal();
  $("#recoveryPassword").focus();
}

// Checks the master password against what is stored, so a wrong one never reaches the key screen.
async function verifiedPassword() {
  const password = $("#recoveryPassword").value;
  if (!password) throw new Error("Escribe tu clave maestra.");
  try { await openEnvelope(password, ctx.store.currentEnvelope()); }
  catch { throw new Error("No se pudo verificar la clave maestra."); }
  return password;
}

// Two distinct four-character groups (the ninth is the single check character), chosen without bias.
const pickGroups = () => secureShuffle([0, 1, 2, 3, 4, 5, 6, 7]).slice(0, 2).sort((a, b) => a - b);

export async function prepareRecovery(event) {
  event?.preventDefault();
  if (!state.key || state.demo || ctx.busy || !$("#recoveryDialog").open) return;
  $("#recoveryError").textContent = "";
  ctx.busy = true;
  const generation = ctx.session;
  const target = ctx.store;
  try {
    const password = await verifiedPassword();
    const bytes = generateRecoveryBytes();
    let text, created;
    try {
      text = await formatRecoveryKey(bytes);
      // A fresh data key every time: a new recovery key makes the previous one useless.
      created = await createV2(state.vault, password, bytes);
    } finally { bytes.fill(0); }
    if (generation !== ctx.session || target !== ctx.store || !$("#recoveryDialog").open) return;
    pending = { ...created, text, groups: pickGroups(), generation, target };
    $("#recoveryPassword").value = "";
    $("#recoveryKeyText").textContent = text;
    $("#recoveryKeyFor").textContent = `${state.vault.profile?.username ?? "Usuario"} · ${new Date().toLocaleDateString("es")}`;
    step("Show");
    $("#recoveryTitle").focus();
  } catch (error) {
    if (generation === ctx.session) $("#recoveryError").textContent = error.message;
  } finally { ctx.busy = false; }
}

export function showRecoveryConfirm() {
  if (!pending) return;
  const [a, b] = pending.groups;
  $("#recoveryConfirmText").textContent = "Para comprobar que la guardaste, escribe dos de sus grupos.";
  $("#recoveryCheckALabel").textContent = `Grupo ${a + 1}`;
  $("#recoveryCheckBLabel").textContent = `Grupo ${b + 1}`;
  $("#recoveryCheckA").value = "";
  $("#recoveryCheckB").value = "";
  $("#recoveryConfirmError").textContent = "";
  step("Confirm");
  $("#recoveryCheckA").focus();
}

export function backToRecoveryKey() {
  if (!pending) return;
  step("Show");
  $("#recoveryTitle").focus();
}

export async function commitRecovery() {
  if (!pending || ctx.busy || !state.key) return;
  const groups = pending.text.split("-");
  const typed = [$("#recoveryCheckA").value, $("#recoveryCheckB").value].map(normalizeRecoveryKey);
  if (typed[0] !== groups[pending.groups[0]] || typed[1] !== groups[pending.groups[1]]) {
    $("#recoveryConfirmError").textContent = "Esos grupos no coinciden. Vuelve a ver la clave y revisa lo que anotaste.";
    return;
  }
  const job = pending;
  ctx.busy = true;
  try {
    await withStorageLock(() => {
      if (job.generation !== ctx.session || job.target !== ctx.store || !state.key) throw new Error("La bóveda se bloqueó. Vuelve a abrirla e inténtalo de nuevo.");
      const keys = activeKeys();
      // The envelope about to be replaced, read under the lock. A v1 one is kept unrotated, written first:
      // if that write fails nothing has changed yet. A changed vault makes commit() refuse below.
      const earlierBackup = localStorage.getItem(keys.v1Backup);
      let wroteBackup = false;
      if (job.target.matchesCurrent()) {
        const replaced = validateEnvelope(JSON.parse(localStorage.getItem(job.target.storageKey)));
        if (replaced.format === FORMAT_V1) {
          localStorage.setItem(keys.v1Backup, JSON.stringify({ format: V1_BACKUP_FORMAT, savedAt: new Date().toISOString(), envelope: replaced }));
          wroteBackup = true;
        }
      }
      try { job.target.commit(job.envelope); }
      catch (error) {
        // The vault stays v1: do not leave a "previous format" copy that describes a migration that never happened.
        if (wroteBackup) {
          try { if (earlierBackup === null) localStorage.removeItem(keys.v1Backup); else localStorage.setItem(keys.v1Backup, earlierBackup); }
          catch { /* The slot is still a valid v1 copy of this vault; it expires on its own. */ }
        }
        throw error;
      }
      state.keys = job.keys;
      state.key = job.keys.key;
      // Earlier exports cannot be opened with the new recovery key: ask for a fresh copy.
      try { localStorage.removeItem(keys.lastExport); } catch { /* The reminder is best effort. */ }
    }, job.target);
  } catch (error) {
    $("#recoveryConfirmError").textContent = error.name === "StorageWriteError" ? error.message : (error.message || "No se pudo guardar la clave de recuperación.");
    return;
  } finally { ctx.busy = false; }
  pending = null;
  $("#recoveryDialog").close();
  updateExportReminder();
  showToast("Clave de recuperación activada. Exporta ahora una copia cifrada.");
}

export async function disableRecovery() {
  if (!state.key || state.demo || ctx.busy || !$("#recoveryDialog").open) return;
  $("#recoveryError").textContent = "";
  ctx.busy = true;
  const generation = ctx.session;
  const target = ctx.store;
  let created;
  try {
    created = await createV2(state.vault, await verifiedPassword());
  } catch (error) {
    $("#recoveryError").textContent = error.message;
    return;
  } finally { ctx.busy = false; }
  if (generation !== ctx.session || target !== ctx.store) return;
  if (!(await confirmAction({ title: "Desactivar la clave de recuperación", message: "Tu clave de recuperación dejará de servir para esta bóveda. Las copias que exportaste antes seguirán abriéndose con ella.", confirmText: "Desactivar", danger: true }))) return;
  if (generation !== ctx.session || target !== ctx.store || ctx.busy) return;
  ctx.busy = true;
  try {
    await withStorageLock(() => {
      if (generation !== ctx.session || target !== ctx.store || !state.key) throw new Error("La bóveda se bloqueó. Vuelve a abrirla e inténtalo de nuevo.");
      target.commit(created.envelope);
      state.keys = created.keys;
      state.key = created.keys.key;
    }, target);
  } catch (error) {
    if ($("#recoveryDialog").open) $("#recoveryError").textContent = error.message;
    return;
  } finally { ctx.busy = false; }
  $("#recoveryDialog").close();
  showToast("Clave de recuperación desactivada.");
}

export function copyRecoveryKey() {
  if (pending) void copySecret(pending.text);
}

// The print-only sheet stays selected until the print job is done: some engines return from print() early.
export function printRecoveryKey() {
  if (!pending) return;
  document.body.classList.add("print-recovery");
  window.addEventListener("afterprint", () => document.body.classList.remove("print-recovery"), { once: true });
  window.print();
}

export function downloadV1Backup() {
  const backup = readV1Backup();
  if (!backup) { showToast("Ya no existe la copia en formato anterior."); return; }
  downloadEnvelope(backup.envelope, "formato-anterior");
}

export async function deleteV1Backup() {
  if (!readV1Backup()) { renderStatus(); return; }
  if (!(await confirmAction({ title: "Eliminar la copia en formato anterior", message: "Ya no podrás volver a una versión anterior a 0.8.0 con esta copia local. Las copias que exportaste se conservan.", confirmText: "Eliminar copia", danger: true }))) return;
  try { localStorage.removeItem(activeKeys().v1Backup); } catch { showToast("No se pudo eliminar la copia."); }
  renderStatus();
}

export function bindRecoveryEvents() {
  $("#recoveryButton").addEventListener("click", showRecovery);
  $("#recoveryForm").addEventListener("submit", prepareRecovery);
  $("#recoveryCancel").addEventListener("click", () => $("#recoveryDialog").close());
  $("#recoveryShowCancel").addEventListener("click", () => $("#recoveryDialog").close());
  $("#recoveryShown").addEventListener("click", showRecoveryConfirm);
  $("#recoveryBack").addEventListener("click", backToRecoveryKey);
  $("#recoveryConfirm").addEventListener("click", commitRecovery);
  $("#recoveryDisable").addEventListener("click", disableRecovery);
  $("#recoveryCopy").addEventListener("click", copyRecoveryKey);
  $("#recoveryPrint").addEventListener("click", printRecoveryKey);
  $("#recoveryV1Download").addEventListener("click", downloadV1Backup);
  $("#recoveryV1Delete").addEventListener("click", deleteV1Backup);
  // Closing for any reason forgets the shown key; it is never stored.
  $("#recoveryDialog").addEventListener("close", resetRecovery);
}
