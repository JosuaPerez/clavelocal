import test from "node:test";
import assert from "node:assert/strict";
import { RECOVERY_BYTES, RecoveryKeyFormatError, formatRecoveryKey, generateRecoveryBytes, normalizeRecoveryKey, parseRecoveryKey } from "../src/core/recovery-key.mjs";

const fixed = Uint8Array.from({ length: RECOVERY_BYTES }, (_, i) => (i * 37 + 11) & 255);

test("la clave tiene 160 bits, 33 caracteres en grupos de cuatro y vuelve a los mismos bytes", async () => {
  for (const bytes of [fixed, new Uint8Array(RECOVERY_BYTES), new Uint8Array(RECOVERY_BYTES).fill(255), generateRecoveryBytes()]) {
    const text = await formatRecoveryKey(bytes);
    assert.match(text, /^(?:[0-9A-HJKMNP-TV-Z]{4}-){8}[0-9A-HJKMNP-TV-Z]$/);
    assert.deepEqual(await parseRecoveryKey(text), bytes);
  }
});

test("acepta minúsculas, espacios y caracteres que se confunden", async () => {
  const text = await formatRecoveryKey(fixed);
  assert.deepEqual(await parseRecoveryKey(` ${text.toLowerCase().replace(/-/g, " ")} `), fixed);
  const lookalike = text.replace(/0/g, "O").replace(/1/g, "l");
  assert.deepEqual(await parseRecoveryKey(lookalike), fixed);
  assert.equal(normalizeRecoveryKey("ab-c d\nio"), "ABCD10");
});

test("detecta errores de tecleo y longitudes incorrectas", async () => {
  const text = await formatRecoveryKey(fixed);
  const check = text.at(-1);
  const wrongCheck = text.slice(0, -1) + (check === "0" ? "1" : "0");
  await assert.rejects(parseRecoveryKey(wrongCheck), RecoveryKeyFormatError);
  await assert.rejects(parseRecoveryKey(text.slice(0, -2)), RecoveryKeyFormatError);
  await assert.rejects(parseRecoveryKey(`${text}A`), RecoveryKeyFormatError);
  await assert.rejects(parseRecoveryKey(text.replace(/[A-Z]/, "U")), RecoveryKeyFormatError);
  await assert.rejects(parseRecoveryKey(""), RecoveryKeyFormatError);
  // Swapping two different neighbouring characters changes the bytes; the check catches it (or the bytes differ).
  const clean = normalizeRecoveryKey(text);
  const i = [...clean].findIndex((c, k) => k < 31 && c !== clean[k + 1]);
  const swapped = clean.slice(0, i) + clean[i + 1] + clean[i] + clean.slice(i + 2);
  await parseRecoveryKey(swapped).then((bytes) => assert.notDeepEqual(bytes, fixed), (error) => assert.ok(error instanceof RecoveryKeyFormatError));
});

test("solo da formato a 20 bytes", async () => {
  await assert.rejects(formatRecoveryKey(new Uint8Array(19)));
  await assert.rejects(formatRecoveryKey([1, 2, 3]));
});
