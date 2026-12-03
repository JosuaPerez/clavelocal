// Toast messages and the app's own confirmation dialog.
import { $, elements } from "./context.mjs";

let toastTimer;

// Restaura el foco al elemento que abrió el diálogo cuando este se cierra.
for (const dialog of document.querySelectorAll("dialog")) {
  const originalShowModal = dialog.showModal.bind(dialog);
  dialog.showModal = (...args) => {
    dialog._previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return originalShowModal(...args);
  };
  dialog.addEventListener("close", () => {
    const previous = dialog._previousFocus;
    dialog._previousFocus = null;
    if (previous?.isConnected) {
      previous.focus();
      return;
    }
    const fallback = document.getElementById("searchInput") || document.getElementById("newEntryButton") || document.querySelector("main h1, main h2, [tabindex='-1']");
    if (fallback instanceof HTMLElement) fallback.focus();
  });
}

// Sustituye a confirm() del sistema: mismo aspecto que el resto de la app y texto específico en cada acción.
export function confirmAction({ title, message, confirmText = "Confirmar", danger = false }) {
  const dialog = $("#confirmDialog");
  $("#confirmTitle").textContent = title;
  $("#confirmMessage").textContent = message;
  const ok = $("#confirmOk");
  ok.textContent = confirmText;
  ok.classList.toggle("danger-button", danger);
  return new Promise((resolve) => {
    const finish = (value) => { dialog.removeEventListener("close", onClose); ok.onclick = null; $("#confirmCancel").onclick = null; if (dialog.open) dialog.close(); resolve(value); };
    const onClose = () => finish(false);
    ok.onclick = () => finish(true);
    $("#confirmCancel").onclick = () => finish(false);
    dialog.addEventListener("close", onClose);
    dialog.showModal();
    $("#confirmCancel").focus();
  });
}

export function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elements.toast.classList.remove("show"), 2600);
}
