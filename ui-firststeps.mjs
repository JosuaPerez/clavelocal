// First steps checklist and its local progress flags.
import { firstSteps } from "./firststeps.mjs";
import { state, $, activeKeys } from "./ui-context.mjs";
import { openEntryDialog } from "./ui-entries.mjs";
import { showHealth } from "./ui-health.mjs";
import { showSettings } from "./ui-security.mjs";

function readFlag(key) {
  try { return localStorage.getItem(key) === "1"; }
  catch { return false; }
}

export function setFlag(key) {
  try { localStorage.setItem(key, "1"); }
  catch { /* Onboarding progress is best effort. */ }
}

const STEP_ACTIONS = {
  entry: () => openEntryDialog(),
  lock: () => showSettings(),
  health: () => showHealth(),
};

export function renderFirstSteps() {
  const section = $("#firstSteps");
  const hidden = !state.key || state.demo || readFlag(activeKeys().dismissed);
  const result = firstSteps({
    entryCount: state.vault?.entries?.length || 0,
    lockReviewed: readFlag(activeKeys().lockReviewed),
    healthReviewed: readFlag(activeKeys().healthReviewed),
  });
  section.hidden = hidden || result.complete;
  if (section.hidden) return;
  $("#firstStepsProgress").textContent = `${result.done} de ${result.total}`;
  const list = $("#firstStepsList");
  list.replaceChildren();
  for (const [index, step] of result.steps.entries()) {
    const item = document.createElement("li");
    item.dataset.done = String(step.done);
    const mark = document.createElement("span");
    mark.className = "step-mark";
    mark.textContent = step.done ? "✓" : String(index + 1);
    mark.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    const title = document.createElement("span");
    title.className = "step-title";
    title.textContent = step.title;
    const hint = document.createElement("span");
    hint.className = "step-hint";
    hint.textContent = step.done ? "Hecho" : step.hint;
    text.append(title, hint);
    item.append(mark, text);
    if (!step.done) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary-button";
      button.textContent = step.action;
      button.addEventListener("click", () => STEP_ACTIONS[step.id]());
      item.append(button);
    }
    list.append(item);
  }
}
