// Password and passphrase generator.
import { generatePassphrase, passphraseEntropyBits } from "../core/passphrase.mjs";
import { passphraseWords } from "../core/wordlist-es.mjs";
import { $, elements } from "./context.mjs";

function unbiasedIndex(max) {
  const limit = Math.floor(256 / max) * max;
  const buffer = new Uint8Array(1);
  do crypto.getRandomValues(buffer); while (buffer[0] >= limit);
  return buffer[0] % max;
}

export function secureShuffle(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = unbiasedIndex(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

export function generatePassword() {
  const sets = [];
  if ($("#useUppercase").checked) sets.push("ABCDEFGHJKLMNPQRSTUVWXYZ");
  if ($("#useLowercase").checked) sets.push("abcdefghijkmnopqrstuvwxyz");
  if ($("#useNumbers").checked) sets.push("23456789");
  if ($("#useSymbols").checked) sets.push("!@#$%^&*()-_=+[]{};:,.?");
  if (!sets.length) {
    $("#useLowercase").checked = true;
    sets.push("abcdefghijkmnopqrstuvwxyz");
  }
  const length = Math.max(Number(elements.passwordLength.value), sets.length);
  const password = sets.map((set) => set[unbiasedIndex(set.length)]);
  const combined = sets.join("");
  while (password.length < length) password.push(combined[unbiasedIndex(combined.length)]);
  return secureShuffle(password).join("");
}

function strengthOf(password) {
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^A-Za-z0-9]/.test(password)) pool += 28;
  const entropy = password.length * Math.log2(Math.max(pool, 1));
  if (entropy < 50) return { label: "Débil", width: 25, color: "#ff7b86" };
  if (entropy < 75) return { label: "Aceptable", width: 50, color: "#f2c86b" };
  if (entropy < 100) return { label: "Fuerte", width: 75, color: "#7de0d2" };
  return { label: "Muy fuerte", width: 100, color: "#7cf5bc" };
}

function updateStrength(password, fill, label) {
  const strength = strengthOf(password);
  fill.style.width = `${strength.width}%`;
  fill.style.background = strength.color;
  label.textContent = `Estimación por longitud y variedad · ${password.length} caracteres. No detecta frases predecibles.`;
}

export function refreshGeneratedPassword() {
  const phrase = $("#modePassphrase").checked;
  $("#passwordOptions").hidden = phrase;
  $("#passphraseOptions").hidden = !phrase;
  if (!phrase) {
    const password = generatePassword();
    elements.generatedPassword.textContent = password;
    updateStrength(password, elements.generatorStrengthFill, elements.generatorStrengthLabel);
    return;
  }
  const options = { words: Number($("#passphraseWords").value), separator: $("#passphraseSeparator").value, capitalize: $("#passphraseCapitalize").checked, addNumber: $("#passphraseNumber").checked };
  elements.generatedPassword.textContent = generatePassphrase(options);
  const bits = passphraseEntropyBits(options);
  elements.generatorStrengthFill.style.width = `${bits < 50 ? 25 : bits < 75 ? 60 : 100}%`;
  elements.generatorStrengthFill.style.background = bits < 50 ? "#ff7b86" : bits < 75 ? "#f2c86b" : "#7cf5bc";
  elements.generatorStrengthLabel.textContent = `Unos ${Math.round(bits)} bits: ${options.words} palabras elegidas al azar de una lista pública de ${passphraseWords.length}${options.addNumber ? " y un dígito" : ""}. Solo vale si la elección es realmente aleatoria; no sustituyas palabras.`;
}

export function openGenerator() {
  refreshGeneratedPassword();
  elements.generatorDialog.showModal();
}
