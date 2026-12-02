// Entry list, filters, pagination, editor, favorites and secret copy.
import { createClipboardCleaner } from "../core/clipboard.mjs";
import { describeEntryPassword } from "../core/strength.mjs";
import { PAGE_SIZE, state, $, $$, elements, persistVault } from "./context.mjs";
import { confirmAction, showToast } from "./dialogs.mjs";
import { renderFirstSteps } from "./firststeps.mjs";
import { generatePassword } from "./generator.mjs";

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

export function renderEntries() {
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
    button.setAttribute("aria-pressed", String(state.filter === category));
    const icon = document.createElement("span"); icon.className = "nav-icon"; icon.setAttribute("aria-hidden","true"); icon.textContent = "•";
    const label = document.createElement("span"); label.textContent = category;
    const count = document.createElement("b"); count.textContent = String(counts.get(category) || 0);
    button.append(icon, label, count);
    button.addEventListener("click", () => setFilter(category));
    elements.categoryNav.append(button);
  }
  $$("[data-view]").forEach((button) => { const on = button.dataset.view === state.filter; button.classList.toggle("active", on); button.setAttribute("aria-pressed", String(on)); });
}

export function setFilter(filter) {
  state.filter = filter;
  state.page = 1;
  renderEntries();
}

export function openEntryDialog(entry = null) {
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

export async function saveEntry(event) {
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

export const clipboardCleaner = createClipboardCleaner({
  clipboard: { readText: () => navigator.clipboard.readText(), writeText: (value) => navigator.clipboard.writeText(value) },
  onBlocked: () => showToast("El navegador no permitió limpiar el portapapeles. Copia otro texto para reemplazar la contraseña."),
});

export async function copySecret(value) {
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
