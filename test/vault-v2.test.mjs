import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  FORMAT_V1, FORMAT_V2, MAX_FILE_BYTES, STORAGE_KEY, VaultStore, createV2, envelopeHasRecovery, openEnvelope, openVault,
  openWithRecovery, rewrapMaster, sealEnvelope, validateEnvelope,
} from "../src/core/vault.mjs";
import { openSession, rekeySession } from "../src/core/session.mjs";
import { generateRecoveryBytes } from "../src/core/recovery-key.mjs";

const password = "golden-ficticia-no-usar-en-la-vida-real";
const next = "nube-camino-faro-ficticio";
const vault = {
  version: 1,
  profile: { version: 1, username: "Prueba" },
  entries: [{ id: "a", site: "Correo de ejemplo", username: "ana@example.invalid", category: "Personal", password: "Ejemplo-123!", notes: "", favorite: false, updatedAt: "2026-01-01T00:00:00.000Z" }],
};
const clone = (value) => structuredClone(value);
function memory(envelope) {
  const values = new Map(envelope ? [[STORAGE_KEY, JSON.stringify(envelope)]] : []);
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
}

test("v2 abre con la clave maestra y con la de recuperación", async () => {
  const recovery = generateRecoveryBytes();
  const { envelope } = await createV2(vault, password, recovery);
  assert.equal(envelope.format, FORMAT_V2);
  assert.deepEqual(envelope.wraps.map((wrap) => wrap.type), ["master", "recovery"]);
  assert.ok(envelopeHasRecovery(envelope));
  assert.deepEqual((await openEnvelope(password, envelope)).vault, vault);
  assert.deepEqual((await openWithRecovery(recovery, envelope)).vault, vault);
});

test("v2 sin recuperación solo abre con la clave maestra", async () => {
  const { envelope } = await createV2(vault, password);
  assert.equal(envelopeHasRecovery(envelope), false);
  await assert.rejects(openWithRecovery(generateRecoveryBytes(), envelope));
  assert.deepEqual((await openEnvelope(password, envelope)).vault, vault);
});

test("clave maestra o de recuperación incorrecta no abre", async () => {
  const { envelope } = await createV2(vault, password, generateRecoveryBytes());
  await assert.rejects(openEnvelope("otra-clave-ficticia-distinta", envelope));
  await assert.rejects(openWithRecovery(generateRecoveryBytes(), envelope));
});

test("cambiar la clave maestra no recifra los datos ni toca la recuperación", async () => {
  const recovery = generateRecoveryBytes();
  const { envelope } = await createV2(vault, password, recovery);
  const { envelope: rewrapped } = await rewrapMaster(envelope, password, next);
  assert.deepEqual(rewrapped.cipher, envelope.cipher);
  assert.deepEqual(rewrapped.wraps.find((wrap) => wrap.type === "recovery"), envelope.wraps.find((wrap) => wrap.type === "recovery"));
  assert.notDeepEqual(rewrapped.wraps.find((wrap) => wrap.type === "master"), envelope.wraps.find((wrap) => wrap.type === "master"));
  assert.deepEqual((await openEnvelope(next, rewrapped)).vault, vault);
  await assert.rejects(openEnvelope(password, rewrapped));
  assert.deepEqual((await openWithRecovery(recovery, rewrapped)).vault, vault);
  await assert.rejects(rewrapMaster(envelope, "otra-clave-ficticia-distinta", next));
});

test("guardar con las claves de sesión conserva las envolturas y cambia el IV", async () => {
  const { envelope, keys } = await createV2(vault, password, generateRecoveryBytes());
  const edited = { ...vault, entries: [...vault.entries, { ...vault.entries[0], id: "b", site: "Otro sitio" }] };
  const saved = await sealEnvelope(keys, edited);
  assert.deepEqual(saved.wraps, envelope.wraps);
  assert.notEqual(saved.cipher.iv, envelope.cipher.iv);
  assert.deepEqual((await openEnvelope(password, saved)).vault, edited);
});

test("el orden de las envolturas no importa, pero no se admiten duplicadas ni desconocidas", async () => {
  const { envelope } = await createV2(vault, password, generateRecoveryBytes());
  const reversed = { ...clone(envelope), wraps: [...clone(envelope.wraps)].reverse() };
  assert.deepEqual((await openEnvelope(password, reversed)).vault, vault);
  const master = envelope.wraps[0];
  for (const wraps of [[], [master, master], [envelope.wraps[1]], [master, { ...master, type: "otra" }], [master, envelope.wraps[1], master]]) {
    assert.throws(() => validateEnvelope({ ...clone(envelope), wraps }), undefined, JSON.stringify(wraps.map((w) => w.type)));
  }
});

test("v2 rechaza campos extra, parámetros extremos y tamaños inesperados antes de derivar", async () => {
  const { envelope } = await createV2(vault, password, generateRecoveryBytes());
  const cases = [
    (e) => { e.extra = 1; },
    (e) => { e.cipher.name = "AES-128-GCM"; },
    (e) => { e.cipher.iv = Buffer.alloc(16).toString("base64"); },
    (e) => { e.wraps[0].kdf.iterations = 1; },
    (e) => { e.wraps[0].kdf.iterations = 1e9; },
    (e) => { e.wraps[0].kdf.salt = Buffer.alloc(8).toString("base64"); },
    (e) => { e.wraps[0].data = Buffer.alloc(32).toString("base64"); },
    (e) => { e.wraps[0].extra = true; },
    (e) => { e.wraps[1].kdf.name = "PBKDF2-SHA256"; },
    (e) => { e.wraps[1].kdf.iterations = 1; },
    (e) => { e.wraps[1].iv = "no-es-base64"; },
    (e) => { e.wraps = {}; },
    (e) => { e.cipher.data = "A".repeat(MAX_FILE_BYTES); },
  ];
  for (const [index, mutate] of cases.entries()) {
    const copy = clone(envelope);
    mutate(copy);
    assert.throws(() => validateEnvelope(copy), undefined, `caso ${index}`);
    await assert.rejects(openEnvelope(password, copy), undefined, `caso ${index}`);
  }
});

test("una envoltura de otro tipo o unos datos alterados no abren", async () => {
  const recovery = generateRecoveryBytes();
  const { envelope } = await createV2(vault, password, recovery);
  // A recovery wrap relabelled as master fails authentication (distinct AAD per wrap type).
  const swapped = clone(envelope);
  swapped.wraps = [{ ...clone(envelope.wraps[1]), type: "master", kdf: clone(envelope.wraps[0].kdf) }];
  await assert.rejects(openEnvelope(password, swapped));
  const tampered = clone(envelope);
  const bytes = Buffer.from(tampered.cipher.data, "base64");
  bytes[0] ^= 1;
  tampered.cipher.data = bytes.toString("base64");
  await assert.rejects(openEnvelope(password, tampered));
  await assert.rejects(openWithRecovery(recovery, tampered));
});

test("v1 sigue abriendo igual con openEnvelope y openVault rechaza v2", async () => {
  for (const factor of [310, 600]) {
    const v1 = JSON.parse(await readFile(new URL(`vectors/v1-${factor}k.json`, import.meta.url), "utf8"));
    const opened = await openEnvelope(password, v1);
    assert.equal(opened.keys.format, FORMAT_V1);
    assert.equal(opened.keys.iterations, factor * 1000);
    assert.deepEqual(opened.vault, (await openVault(password, v1)).vault);
    assert.equal(envelopeHasRecovery(v1), false);
  }
  const { envelope } = await createV2(vault, password);
  await assert.rejects(openVault(password, envelope));
});

test("openSession abre v2 sin escribir y rekeySession solo reenvuelve", async () => {
  const recovery = generateRecoveryBytes();
  const { envelope } = await createV2(vault, password, recovery);
  const storage = memory(envelope);
  const store = new VaultStore(storage);
  const opened = await openSession(store, password, () => assert.fail("Must not create"));
  assert.equal(opened.keys.format, FORMAT_V2);
  assert.equal(opened.warning, "");
  assert.equal(storage.getItem(STORAGE_KEY), JSON.stringify(envelope));
  let active;
  await rekeySession(store, { current: password, next, vault: opened.vault, onCommit: (result) => { active = result; } });
  const saved = JSON.parse(storage.getItem(STORAGE_KEY));
  assert.equal(active.keys.format, FORMAT_V2);
  assert.deepEqual(saved.cipher, envelope.cipher);
  assert.equal(active.previous, JSON.stringify(envelope));
  assert.deepEqual((await openEnvelope(next, saved)).vault, vault);
  assert.deepEqual((await openWithRecovery(recovery, saved)).vault, vault);
  await assert.rejects(rekeySession(store, { current: "otra-clave-ficticia-distinta", next: password, vault }), /No se pudo verificar/);
});

test("tras recuperar, la bóveda rotada abre con la clave nueva y no con la de recuperación usada", async () => {
  const recovery = generateRecoveryBytes();
  const { envelope: before } = await createV2(vault, password, recovery);
  const { vault: recovered } = await openWithRecovery(recovery, before);
  const { envelope: after } = await createV2(recovered, next);
  assert.deepEqual((await openEnvelope(next, after)).vault, vault);
  assert.equal(envelopeHasRecovery(after), false);
  await assert.rejects(openWithRecovery(recovery, after));
  await assert.rejects(openEnvelope(password, after));
  assert.notEqual(after.cipher.data, before.cipher.data);
  // The replaced envelope (kept as `.previous`) still opens with the key that was used.
  assert.deepEqual((await openWithRecovery(recovery, before)).vault, vault);
});
