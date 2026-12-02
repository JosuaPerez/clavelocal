// Restore an encrypted copy and import from other managers (CSV and Bitwarden JSON).
import { parseCsv, planCsvImport } from "../core/csv.mjs";
import { SOURCE_LABELS, detectCsvSource, isBitwardenExport, planBitwardenExport } from "../core/importers.mjs";
import { cacheProfile } from "../core/profile.mjs";
import { MAIN_ID, loadProfiles } from "../core/profiles.mjs";
import { FORMAT_V2, MAX_FILE_BYTES, randomBytes, deriveKey, encryptVault, envelopeHasRecovery, openEnvelope, validateEnvelope } from "../core/vault.mjs";
import { clearLastExport } from "./backup.mjs";
import { state, $, $$, elements, withStorageLock, persistVault, ctx } from "./context.mjs";
import { confirmAction, showToast } from "./dialogs.mjs";
import { renderEntries } from "./entries.mjs";
import { syncProfileName } from "./profiles.mjs";
import { lockVault } from "./session.mjs";

let pendingImport = null;

let pendingCsv = null;

let csvPlan = null;

let csvSource = "";

let importIntent = "restore";

function expectedError(message) {
  const error = new Error(message);
  error.expected = true;
  return error;
}

export async function importVault(file) {
  if (!file) return;
  if (state.demo || ctx.busy) return;
  const isCsv = /\.csv$/i.test(file.name);
  try {
    if (isCsv) {
      if (!state.key) throw new Error("Abre o crea tu bóveda antes de importar un CSV.");
      const generation = ctx.session;
      if (file.size > MAX_FILE_BYTES) throw new Error("El CSV supera 4 MiB.");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (generation !== ctx.session || !state.key) return;
      pendingCsv = parseCsv(text);
      csvSource = detectCsvSource(pendingCsv.headers);
      renderCsvMapping();
      $("#csvDialog").showModal();
      return;
    }
    if (file.size > MAX_FILE_BYTES) throw new Error();
    const generation = ctx.session;
    const data = JSON.parse(await file.text());
    if (generation !== ctx.session) return;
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

export function clearCsv() {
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

export async function confirmCsv(event) {
  event.preventDefault();
  if (!state.key || state.demo || ctx.busy || !csvPlan?.entries.length || !$("#csvAcknowledge").checked) return;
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

// Restoring can switch the recovery key on or off for this user; say so before replacing.
function recoveryNotice(target, imported) {
  let current = false;
  try { current = envelopeHasRecovery(JSON.parse(localStorage.getItem(target.storageKey))); } catch { /* No readable vault: nothing to lose. */ }
  if (envelopeHasRecovery(imported)) return " La copia trae su propia clave de recuperación: servirá la que se guardó con ella.";
  return current ? " La copia no tiene clave de recuperación: la de este usuario dejará de servir." : "";
}

export async function confirmImport(event) {
  event.preventDefault();
  if (ctx.busy || !pendingImport) return;
  ctx.busy = true;
  const generation = ctx.session;
  const imported = pendingImport;
  const target = ctx.store;
  const pid = state.profileId;
  try {
    const password = $("#importPassword").value;
    const opened = await openEnvelope(password, imported);
    // A v2 copy is kept as it is: it brings its own master and recovery wraps. A v1 copy gets a fresh salt.
    let migrated = imported;
    if (imported.format !== FORMAT_V2) {
      const salt = randomBytes(16);
      const key = await deriveKey(password, salt);
      migrated = await encryptVault(key, opened.vault, salt);
    }
    if (ctx.session !== generation || pendingImport !== imported) return;
    if (!(await confirmAction({ title: "Reemplazar la bóveda", message: `Copia verificada con ${opened.vault.entries.length} entradas. Conservaremos una copia cifrada anterior cuando exista.${recoveryNotice(target, imported)}`, confirmText: "Reemplazar bóveda", danger: true }))) return;
    await withStorageLock(() => {
      if (ctx.session !== generation || target !== ctx.store) throw new Error("Operación cancelada");
      target.commit(migrated);
      clearLastExport();
    }, target);
    if (generation !== ctx.session || target !== ctx.store) return;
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
  } finally { ctx.busy = false; $("#importPassword").value = ""; }
}

export function resetPendingImport() {
  pendingImport = null;
}

export function resetImports() {
  pendingImport = null;
  clearCsv();
}

// Opens the file picker for one of the two flows; the chosen intent decides which formats are accepted.
export function chooseImportFile(intent) {
  importIntent = intent;
  elements.importFile.accept = intent === "restore" ? ".json,application/json" : ".csv,.json,text/csv,application/json";
  elements.importFile.click();
}
