import test from "node:test";
import assert from "node:assert/strict";
import { PROFILES_KEY, MAX_PROFILES, MAIN_ID, profileKeys, loadProfiles, addProfile, renameProfile, removeProfile, setLastProfile } from "../src/core/profiles.mjs";
import { PROFILE_KEY } from "../src/core/profile.mjs";

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  const reads = [];
  return {
    values, reads,
    getItem: (key) => { reads.push(key); return values.has(key) ? values.get(key) : null; },
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: (key) => { values.delete(key); },
    key: (i) => [...values.keys()][i] ?? null,
    get length() { return values.size; }
  };
}
const ID = "a1b2c3d4";

test("constantes del índice", () => {
  assert.equal(PROFILES_KEY, "clavelocal.profiles.v1");
  assert.equal(MAX_PROFILES, 10);
  assert.equal(MAIN_ID, "main");
});

test("profileKeys deriva las claves del id y rechaza ids no válidos", () => {
  assert.deepEqual(profileKeys("main"), {
    vault: "clavelocal.vault.v1", previous: "clavelocal.vault.v1.previous", v1Backup: "clavelocal.vault.v1.v1-backup", lastExport: "clavelocal.last-export.v1",
    lockReviewed: "clavelocal.first-steps.lock.v1", healthReviewed: "clavelocal.first-steps.health.v1", dismissed: "clavelocal.first-steps.dismissed.v1"
  });
  const keys = profileKeys(ID);
  assert.equal(keys.vault, "clavelocal.vault.v1.a1b2c3d4");
  assert.equal(keys.previous, "clavelocal.vault.v1.a1b2c3d4.previous");
  assert.equal(keys.v1Backup, "clavelocal.vault.v1.a1b2c3d4.v1-backup");
  assert.equal(keys.lastExport, "clavelocal.last-export.v1.a1b2c3d4");
  assert.equal(keys.lockReviewed, "clavelocal.first-steps.lock.v1.a1b2c3d4");
  assert.equal(keys.healthReviewed, "clavelocal.first-steps.health.v1.a1b2c3d4");
  assert.equal(keys.dismissed, "clavelocal.first-steps.dismissed.v1.a1b2c3d4");
  for (const bad of ["../x", "A1B2C3D4", "a1b2c3d", "a1b2c3d45", "", null, undefined, 5]) assert.throws(() => profileKeys(bad));
});

test("reconstruye el índice desde la bóveda antigua y el nombre cacheado", () => {
  const storage = memoryStorage({ "clavelocal.vault.v1": "{}", [PROFILE_KEY]: JSON.stringify({ version: 1, username: "Josua" }) });
  assert.deepEqual(loadProfiles(storage), { profiles: [{ id: "main", name: "Josua" }], lastId: null });
  assert.ok(storage.values.has(PROFILES_KEY));
  assert.deepEqual(loadProfiles(storage).profiles, [{ id: "main", name: "Josua" }]);
});

test("bóveda antigua sin nombre cacheado se llama Perfil 1", () => {
  const storage = memoryStorage({ "clavelocal.vault.v1": "{}" });
  assert.deepEqual(loadProfiles(storage).profiles, [{ id: "main", name: "Perfil 1" }]);
});

test("almacenamiento vacío da lista vacía", () => {
  assert.deepEqual(loadProfiles(memoryStorage()), { profiles: [], lastId: null });
});

test("índice dañado se reconstruye con las bóvedas existentes", () => {
  const storage = memoryStorage({ [PROFILES_KEY]: "{dañado", "clavelocal.vault.v1": "{}", [`clavelocal.vault.v1.${ID}`]: "{}", [`clavelocal.vault.v1.${ID}.previous`]: "{}" });
  assert.deepEqual(loadProfiles(storage).profiles, [{ id: "main", name: "Perfil 1" }, { id: ID, name: "Perfil 2" }]);
});

test("índice con 12 entradas, repetidos e id malicioso queda válido y nunca lee claves inválidas", () => {
  const profiles = [{ id: "../evil", name: "Malo" }, { id: "main", name: "Uno" }, { id: "main", name: "Repetido" }];
  for (let i = 0; i < 10; i++) profiles.push({ id: `0000000${i}`, name: `Usuario ${i}` });
  const storage = memoryStorage({ [PROFILES_KEY]: JSON.stringify({ version: 1, last: "../evil", profiles }) });
  const result = loadProfiles(storage);
  assert.ok(result.profiles.length <= MAX_PROFILES);
  assert.equal(new Set(result.profiles.map((p) => p.id)).size, result.profiles.length);
  assert.ok(result.profiles.every((p) => p.id === "main" || /^[0-9a-f]{8}$/.test(p.id)));
  assert.equal(result.profiles.some((p) => p.id === "../evil"), false);
  assert.equal(result.lastId, null);
  assert.equal(storage.reads.some((key) => key.includes("evil")), false);
});

test("un nombre inválido del índice se sustituye por Perfil N", () => {
  const storage = memoryStorage({ [PROFILES_KEY]: JSON.stringify({ version: 1, last: ID, profiles: [{ id: "main", name: "<b>" }, { id: ID, name: "Ana" }] }) });
  const result = loadProfiles(storage);
  assert.deepEqual(result.profiles, [{ id: "main", name: "Perfil 1" }, { id: ID, name: "Ana" }]);
  assert.equal(result.lastId, ID);
});

test("el fallo al persistir no lanza", () => {
  const storage = memoryStorage({ "clavelocal.vault.v1": "{}" });
  storage.setItem = () => { throw new Error("QuotaExceededError"); };
  assert.equal(loadProfiles(storage).profiles.length, 1);
});

test("addProfile: main primero, id aleatorio después, duplicados y límite", () => {
  const storage = memoryStorage();
  assert.deepEqual(addProfile(storage, "Josua"), { id: "main", name: "Josua" });
  const second = addProfile(storage, "Ana");
  assert.match(second.id, /^[0-9a-f]{8}$/);
  assert.throws(() => addProfile(storage, "josua"), /Ya existe/);
  assert.throws(() => addProfile(storage, "x"), /Usa de 2 a 40/);
  for (let i = 2; i < 10; i++) addProfile(storage, `Usuario ${i}`);
  assert.equal(loadProfiles(storage).profiles.length, 10);
  assert.throws(() => addProfile(storage, "Undécimo"), /hasta 10/);
});

test("renameProfile valida duplicados ajenos y permite cambiar mayúsculas propias", () => {
  const storage = memoryStorage();
  addProfile(storage, "Josua");
  const ana = addProfile(storage, "Ana");
  assert.throws(() => renameProfile(storage, ana.id, "JOSUA"), /Ya existe/);
  assert.deepEqual(renameProfile(storage, ana.id, "ANA"), { id: ana.id, name: "ANA" });
  assert.equal(loadProfiles(storage).profiles.find((p) => p.id === ana.id).name, "ANA");
  assert.throws(() => renameProfile(storage, "00000000", "Otro"));
});

test("removeProfile borra solo las claves del perfil y su entrada", () => {
  const storage = memoryStorage({ "clavelocal.vault.v1": "m", "clavelocal.vault.v1.previous": "mp", [PROFILE_KEY]: JSON.stringify({ version: 1, username: "Josua" }), "clavelocal.last-export.v1": "1", "clavelocal.first-steps.lock.v1": "1" });
  const other = addProfile(storage, "Ana");
  const k = profileKeys(other.id);
  for (const key of Object.values(k)) storage.setItem(key, "x");
  setLastProfile(storage, other.id);
  const before = new Map(storage.values);
  removeProfile(storage, other.id);
  const removed = new Set(Object.values(k));
  for (const [key, value] of before) {
    if (removed.has(key)) assert.equal(storage.values.has(key), false, key);
    else if (key !== PROFILES_KEY) assert.equal(storage.values.get(key), value, key);
  }
  const after = loadProfiles(storage);
  assert.deepEqual(after.profiles.map((p) => p.id), ["main"]);
  assert.equal(after.lastId, null);
});

test("removeProfile de main borra también PROFILE_KEY", () => {
  const storage = memoryStorage({ "clavelocal.vault.v1": "m", [PROFILE_KEY]: JSON.stringify({ version: 1, username: "Josua" }) });
  loadProfiles(storage);
  removeProfile(storage, "main");
  assert.equal(storage.values.has(PROFILE_KEY), false);
  assert.equal(storage.values.has("clavelocal.vault.v1"), false);
});

test("removeProfile ignora el índice manipulado y rechaza ids inválidos", () => {
  const storage = memoryStorage({ [PROFILES_KEY]: JSON.stringify({ version: 1, last: null, profiles: [{ id: "main", name: "X1", vault: "clavelocal.profiles.v1" }] }), secreto: "1" });
  assert.throws(() => removeProfile(storage, "../evil"));
  removeProfile(storage, "main");
  assert.equal(storage.values.get("secreto"), "1");
});

test("setLastProfile guarda el último perfil", () => {
  const storage = memoryStorage();
  addProfile(storage, "Josua");
  setLastProfile(storage, "main");
  assert.equal(loadProfiles(storage).lastId, "main");
  assert.throws(() => setLastProfile(storage, "../x"));
});

test("loadProfiles reconstruye cuando el índice es válido pero queda vacío y existen bóvedas", () => {
  const empty = JSON.stringify({ version: 1, last: null, profiles: [] });
  const storage = memoryStorage({ [PROFILES_KEY]: empty, "clavelocal.vault.v1": "{}", [`clavelocal.vault.v1.${ID}`]: "{}" });
  const index = loadProfiles(storage);
  assert.deepEqual(index.profiles.map((p) => p.id), [MAIN_ID, ID]);
  assert.equal(JSON.parse(storage.values.get(PROFILES_KEY)).profiles.length, 2);
  const none = memoryStorage({ [PROFILES_KEY]: empty });
  assert.deepEqual(loadProfiles(none).profiles, []);
});

test("el nombre duplicado se compara sin distinguir mayúsculas con toLowerCase", () => {
  const storage = memoryStorage();
  addProfile(storage, "Ana");
  assert.throws(() => addProfile(storage, "ANA"), /Ya existe/);
});

test("loadProfiles no escribe nada en una instalación sin bóvedas", () => {
  const storage = memoryStorage();
  assert.deepEqual(loadProfiles(storage), { profiles: [], lastId: null });
  assert.equal(storage.values.size, 0);
});

test("loadProfiles no reescribe un índice que ya está en formato canónico", () => {
  const storage = memoryStorage();
  addProfile(storage, "Ana");
  let writes = 0;
  const original = storage.setItem;
  storage.setItem = (k, v) => { writes++; original(k, v); };
  loadProfiles(storage);
  assert.equal(writes, 0);
});

test("una bóveda main recreada fuera del índice vuelve a aparecer con su nombre cacheado", () => {
  // 0.7.0 borró main y quedó Ana; 0.6.x recreó la bóveda antigua sin tocar el índice.
  const storage = memoryStorage({
    [PROFILES_KEY]: JSON.stringify({ version: 1, last: ID, profiles: [{ id: ID, name: "Ana" }] }),
    [`clavelocal.vault.v1.${ID}`]: "{}",
    "clavelocal.vault.v1": "{}",
    [PROFILE_KEY]: JSON.stringify({ version: 1, username: "Josua" })
  });
  const index = loadProfiles(storage);
  assert.deepEqual(index.profiles, [{ id: ID, name: "Ana" }, { id: MAIN_ID, name: "Josua" }]);
  assert.equal(index.lastId, ID);
  assert.deepEqual(JSON.parse(storage.values.get(PROFILES_KEY)).profiles.map((p) => p.id), [ID, MAIN_ID]);
});

test("una escritura perdida del índice entre pestañas no oculta a un usuario con bóveda", () => {
  const storage = memoryStorage();
  addProfile(storage, "Josua");
  storage.setItem("clavelocal.vault.v1", "{}");
  const ana = addProfile(storage, "Ana");
  storage.setItem(profileKeys(ana.id).vault, "{}");
  // La otra pestaña reescribe el índice que leyó antes de que existiera Ana.
  storage.setItem(PROFILES_KEY, JSON.stringify({ version: 1, last: "main", profiles: [{ id: "main", name: "Josua" }] }));
  assert.deepEqual(loadProfiles(storage).profiles.map((p) => p.id), [MAIN_ID, ana.id]);
  assert.equal(loadProfiles(storage).profiles[1].name, "Perfil 2");
  renameProfile(storage, ana.id, "Ana");
  assert.deepEqual(loadProfiles(storage).profiles, [{ id: MAIN_ID, name: "Josua" }, { id: ana.id, name: "Ana" }]);
});

test("un índice válido pero alterado recupera las bóvedas que falten sin repetir nombres", () => {
  const other = "0f0f0f0f";
  const storage = memoryStorage({
    [PROFILES_KEY]: JSON.stringify({ version: 1, last: null, profiles: [{ id: ID, name: "Perfil 1" }] }),
    "clavelocal.vault.v1": "{}",
    [PROFILE_KEY]: JSON.stringify({ version: 1, username: "perfil 1" }),
    [`clavelocal.vault.v1.${ID}`]: "{}",
    [`clavelocal.vault.v1.${other}`]: "{}",
    "clavelocal.vault.v1.12345678.previous": "{}"
  });
  const index = loadProfiles(storage);
  assert.deepEqual(index.profiles, [{ id: ID, name: "Perfil 1" }, { id: MAIN_ID, name: "Perfil 2" }, { id: other, name: "Perfil 3" }]);
  assert.equal(index.profiles.some((p) => p.id === "12345678"), false);
});

test("la fusión respeta el límite de usuarios", () => {
  const profiles = [];
  const initial = {};
  for (let i = 0; i < MAX_PROFILES; i++) {
    const id = `0000000${i}`;
    profiles.push({ id, name: `Usuario ${i}` });
    initial[`clavelocal.vault.v1.${id}`] = "{}";
  }
  initial[PROFILES_KEY] = JSON.stringify({ version: 1, last: null, profiles });
  initial["clavelocal.vault.v1.ffffffff"] = "{}";
  const index = loadProfiles(memoryStorage(initial));
  assert.equal(index.profiles.length, MAX_PROFILES);
  assert.equal(index.profiles.some((p) => p.id === "ffffffff"), false);
});

test("borrar un usuario no lo resucita en la siguiente carga", () => {
  const storage = memoryStorage();
  addProfile(storage, "Josua");
  storage.setItem("clavelocal.vault.v1", "{}");
  const ana = addProfile(storage, "Ana");
  storage.setItem(profileKeys(ana.id).vault, "{}");
  storage.setItem(profileKeys(ana.id).previous, "{}");
  removeProfile(storage, ana.id);
  assert.deepEqual(loadProfiles(storage).profiles.map((p) => p.id), [MAIN_ID]);
  removeProfile(storage, MAIN_ID);
  assert.deepEqual(loadProfiles(storage).profiles, []);
});
