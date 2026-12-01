// «Olvidé mi clave»: open with the recovery key, set a new master password at once and rotate the data key.
import { assessMasterPassword } from "./strength.mjs";
import { createV2, envelopeHasRecovery, openWithRecovery } from "./vault.mjs";
import { parseRecoveryKey, RecoveryKeyFormatError } from "./recovery-key.mjs";
import { ctx, state, $, activeKeys, withStorageLock } from "./ui-context.mjs";
import { confirmAction, showToast } from "./ui-dialogs.mjs";
import { renderMasterAssessment, resetAuthForm } from "./ui-auth.mjs";
import { showRecovery } from "./ui-recovery.mjs";
import { showRekeyRecovery } from "./ui-security.mjs";
import { unlockUi } from "./ui-session.mjs";

// The decrypted vault between both steps. It never becomes a session until a new master password is saved.
let pending = null;

const step = (name) => {
  $("#forgotStepKey").hidden = name !== "key";
  $("#forgotStepNew").hidden = name !== "new";
};

export function resetForgot() {
  pending = null;
  $("#forgotForm").reset();
  for (const id of ["forgotKeyError", "forgotNewError", "forgotAssessment"]) $(`#${id}`).textContent = "";
  step("key");
}

// Shown only for a selected user whose stored vault has a recovery wrap.
export function updateForgotButton(stored) {
  $("#forgotKeyButton").hidden = !envelopeHasRecovery(stored) || state.adding || state.demo || document.documentElement.dataset.mode === "demo";
}

export function showForgot() {
  if (state.key || state.demo || ctx.busy) return;
  resetForgot();
  $("#forgotDialog").showModal();
  $("#forgotKey").focus();
}

async function checkRecoveryKey() {
  $("#forgotKeyError").textContent = "";
  ctx.busy = true;
  const generation = ctx.session;
  const target = ctx.store;
  let bytes = null;
  try {
    bytes = await parseRecoveryKey($("#forgotKey").value);
    // Reading here also pins the version the new envelope will replace (compare and swap on commit).
    const stored = target.read();
    const { vault } = await openWithRecovery(bytes, stored);
    if (generation !== ctx.session || target !== ctx.store || !$("#forgotDialog").open) return;
    pending = { vault, generation, target };
    $("#forgotKey").value = "";
    step("new");
    $("#forgotNewKey").focus();
  } catch (error) {
    // A well-formed key that does not open says the same whatever the reason (typo-free key of another vault).
    $("#forgotKeyError").textContent = error instanceof RecoveryKeyFormatError ? error.message : "No se pudo abrir la bóveda con esa clave de recuperación.";
  } finally {
    bytes?.fill(0);
    ctx.busy = false;
  }
}

export function updateForgotPolicy() {
  if (!pending) return false;
  return renderMasterAssessment($("#forgotAssessment"), $("#forgotNewKey").value, pending.vault.profile?.username).blocked;
}

async function saveNewMaster() {
  if (!pending || ctx.busy) return;
  $("#forgotNewError").textContent = "";
  const password = $("#forgotNewKey").value;
  const assessment = assessMasterPassword(password, { username: pending.vault.profile?.username });
  if (assessment.blocked) { $("#forgotNewError").textContent = assessment.reasons.join(" "); return; }
  if (password !== $("#forgotConfirmKey").value) { $("#forgotNewError").textContent = "Las claves no coinciden."; return; }
  const job = pending;
  ctx.busy = true;
  let previous = null;
  let created;
  try {
    // A fresh data key and no recovery wrap: the recovery key just used stops opening this vault.
    created = await createV2(job.vault, password);
    await withStorageLock(() => {
      if (job.generation !== ctx.session || job.target !== ctx.store) throw new Error("La bóveda cambió. Vuelve a empezar.");
      previous = job.target.commit(created.envelope);
    }, job.target);
  } catch (error) {
    $("#forgotNewError").textContent = error.name === "StorageWriteError" ? error.message : (error.message || "No se pudo guardar la clave nueva.");
    return;
  } finally { ctx.busy = false; }
  pending = null;
  $("#forgotDialog").close();
  state.keys = created.keys;
  state.key = created.keys.key;
  state.vault = job.vault;
  // Earlier exports open with the old keys only; ask for a fresh copy.
  try { localStorage.removeItem(activeKeys().lastExport); } catch { /* The reminder is best effort. */ }
  resetAuthForm();
  $("#authError").textContent = "";
  unlockUi();
  showRekeyRecovery(previous, "La copia anterior local y los archivos exportados también se abren con la clave de recuperación que acabas de usar.");
  if (await confirmAction({ title: "Clave maestra nueva guardada", message: "La clave de recuperación que usaste ya no sirve para esta bóveda. ¿Quieres generar una nueva ahora?", confirmText: "Generar clave nueva" })) {
    if (state.key) showRecovery();
  } else showToast("Puedes generar una clave de recuperación nueva desde Seguridad.");
}

export function bindForgotEvents() {
  $("#forgotKeyButton").addEventListener("click", showForgot);
  $("#forgotForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if (!$("#forgotStepKey").hidden) void checkRecoveryKey();
    else void saveNewMaster();
  });
  $("#forgotNewSubmit").addEventListener("click", () => void saveNewMaster());
  $("#forgotNewKey").addEventListener("input", updateForgotPolicy);
  for (const id of ["forgotCancel", "forgotNewCancel"]) $(`#${id}`).addEventListener("click", () => $("#forgotDialog").close());
  // Closing drops the decrypted vault: nothing opens without the new master password.
  $("#forgotDialog").addEventListener("close", resetForgot);
}
