// Toast messages and the app's own confirmation dialog.
import { $, elements } from "./ui-context.mjs";

let toastTimer;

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
