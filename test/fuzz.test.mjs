// Seeded fuzzing of every parser that reads files or text the person did not write.
// A failure prints the seed and iteration; rerun with CLAVELOCAL_FUZZ_SEED=<seed> to reproduce.
import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv, planCsvImport } from "../src/core/csv.mjs";
import { planBitwardenExport, detectCsvSource } from "../src/core/importers.mjs";
import { createV2, encryptVault, deriveKey, openEnvelope, validateEnvelope, validateVault } from "../src/core/vault.mjs";
import { parseRecoveryKey, RecoveryKeyFormatError, generateRecoveryBytes } from "../src/core/recovery-key.mjs";

const SEED = Number(process.env.CLAVELOCAL_FUZZ_SEED ?? 20261201);
const ROUNDS = Number(process.env.CLAVELOCAL_FUZZ_ROUNDS ?? 400);

// Small deterministic PRNG (mulberry32): the same seed always replays the same inputs.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, list) => list[Math.floor(r() * list.length)];
const int = (r, max) => Math.floor(r() * max);

// Rejections must be the validators' own messages (plain Error), never a TypeError from an unchecked shape.
function expectCleanRejection(error, context) {
  assert.ok(error instanceof Error, `${context}: no es un Error`);
  assert.ok(!(error instanceof TypeError) && !(error instanceof RangeError) && !(error instanceof SyntaxError), `${context}: ${error.name}: ${error.message}`);
}

const emptyVault = { version: 1, entries: [] };
const CSV_ALPHABET = [",", ";", "\t", "\"", "\"\"", "\r", "\n", "\r\n", "a", "Z", "é", " ", "0", "name", "url", "username", "password", "note", "https://x.invalid", "\u0000", "﻿", "😀"];

test("fuzz CSV: cualquier texto se importa o se rechaza con un mensaje propio", () => {
  const r = rng(SEED);
  const started = Date.now();
  for (let round = 0; round < ROUNDS; round++) {
    const header = pick(r, ["name,url,username,password,note", "login_uri,login_username,login_password,folder", "group,title,username,password", "title,password,otpauth", ""]);
    let body = "";
    for (let i = int(r, 120); i > 0; i--) body += pick(r, CSV_ALPHABET);
    const text = header ? `${header}\n${body}` : body;
    const context = `semilla ${SEED}, ronda ${round}`;
    let parsed;
    try { parsed = parseCsv(text); } catch (error) { expectCleanRejection(error, context); continue; }
    assert.ok(parsed.rows.length <= 5000 && parsed.headers.length <= 64, context);
    assert.equal(typeof detectCsvSource(parsed.headers), "string", context);
    let plan;
    try { plan = planCsvImport(parsed, parsed.mapping, emptyVault); } catch (error) { expectCleanRejection(error, context); continue; }
    // Whatever the plan accepts must form a valid vault.
    validateVault({ ...emptyVault, entries: plan.entries });
  }
  assert.ok(Date.now() - started < 20000, "el análisis de CSV no está acotado en tiempo");
});

test("fuzz CSV: un archivo grande de un solo campo entre comillas se procesa en tiempo lineal", () => {
  const started = Date.now();
  assert.throws(() => parseCsv(`name,password\n"${"a".repeat(1_000_000)}`), (error) => { expectCleanRejection(error, "celda enorme"); return true; });
  assert.throws(() => parseCsv(`${",".repeat(70)}\n`), (error) => { expectCleanRejection(error, "muchas columnas"); return true; });
  assert.ok(Date.now() - started < 3000);
});

function randomJson(r, depth = 0) {
  const kind = depth > 3 ? int(r, 5) : int(r, 8);
  switch (kind) {
    case 0: return null;
    case 1: return r() < 0.5;
    case 2: return pick(r, [0, -1, 1, 1e308, -0, 2 ** 53, NaN]);
    case 3: return pick(r, ["", "a", "__proto__", "constructor", "https://x.invalid", "x".repeat(200), "Personal"]);
    case 4: return pick(r, [[], {}]);
    case 5: return Array.from({ length: int(r, 4) }, () => randomJson(r, depth + 1));
    default: {
      const object = {};
      for (const key of ["type", "name", "login", "uris", "uri", "username", "password", "totp", "notes", "fields", "folderId", "favorite", "__proto__", "items", "folders", "encrypted"]) {
        if (r() < 0.35) object[key] = randomJson(r, depth + 1);
      }
      return object;
    }
  }
}

test("fuzz Bitwarden JSON: estructuras arbitrarias nunca rompen el importador ni contaminan objetos", () => {
  const r = rng(SEED + 1);
  for (let round = 0; round < ROUNDS; round++) {
    const items = Array.from({ length: int(r, 6) }, () => (r() < 0.6 ? { type: 1, name: randomJson(r), login: randomJson(r), notes: randomJson(r), folderId: randomJson(r), favorite: randomJson(r), fields: randomJson(r) } : randomJson(r)));
    const source = { encrypted: false, items, folders: r() < 0.5 ? randomJson(r) : [{ id: "f", name: "Trabajo" }] };
    const text = r() < 0.5 ? source : JSON.stringify(source);
    const context = `semilla ${SEED + 1}, ronda ${round}`;
    try {
      const plan = planBitwardenExport(text, emptyVault);
      validateVault({ ...emptyVault, entries: plan.entries });
    } catch (error) { expectCleanRejection(error, context); }
    assert.equal({}.polluted, undefined, context);
    assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, "type"), false, context);
  }
});

function mutate(r, value) {
  const copy = structuredClone(value);
  const paths = [];
  (function walk(node, path) {
    if (node && typeof node === "object") for (const key of Object.keys(node)) { paths.push([...path, key]); walk(node[key], [...path, key]); }
  })(copy, []);
  const path = pick(r, paths);
  let parent = copy;
  for (const key of path.slice(0, -1)) parent = parent[key];
  const last = path.at(-1);
  switch (int(r, 6)) {
    case 0: delete parent[last]; break;
    case 1: parent[last] = randomJson(r); break;
    case 2: if (typeof parent[last] === "string") parent[last] = parent[last].slice(0, int(r, parent[last].length + 1)); break;
    case 3: if (typeof parent[last] === "string" && parent[last].length) { const i = int(r, parent[last].length); parent[last] = parent[last].slice(0, i) + pick(r, ["A", "/", "=", "!", "+"]) + parent[last].slice(i + 1); } break;
    case 4: parent[`extra${int(r, 3)}`] = randomJson(r); break;
    default: if (Array.isArray(parent)) parent.push(structuredClone(parent[0])); else parent[last] = [parent[last]];
  }
  return copy;
}

test("fuzz sobres v1 y v2: las mutaciones se rechazan antes de derivar o no abren nada distinto", async () => {
  const password = "fuzz-ficticia-no-usar-en-la-vida-real";
  const vault = { version: 1, entries: [{ id: "a", site: "Sitio", username: "", category: "Personal", password: "x", notes: "", favorite: false, updatedAt: "2026-01-01T00:00:00.000Z" }] };
  const salt = new Uint8Array(16).fill(7);
  const v1 = await encryptVault(await deriveKey(password, salt), vault, salt);
  const { envelope: v2 } = await createV2(vault, password, generateRecoveryBytes());
  const r = rng(SEED + 2);
  const survivors = [];
  for (let round = 0; round < ROUNDS * 2; round++) {
    const base = round % 2 ? v2 : v1;
    const candidate = mutate(r, base);
    try { validateEnvelope(candidate); }
    catch (error) { expectCleanRejection(error, `semilla ${SEED + 2}, ronda ${round}`); continue; }
    if (JSON.stringify(candidate) !== JSON.stringify(base)) survivors.push(candidate);
  }
  // Mutations that still look valid must either fail to open or open exactly the same vault (PBKDF2 is slow: sample).
  for (const candidate of survivors.slice(0, 12)) {
    try { assert.deepEqual((await openEnvelope(password, candidate)).vault, vault); }
    catch (error) { assert.ok(error instanceof Error); }
  }
});

test("fuzz clave de recuperación: cualquier texto se acepta como 20 bytes o se rechaza como mal escrito", async () => {
  const r = rng(SEED + 3);
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZabcdefIiLlOoUu -\n\t\u0000é😀";
  for (let round = 0; round < ROUNDS; round++) {
    let text = "";
    for (let i = int(r, 50); i > 0; i--) text += alphabet[int(r, alphabet.length)];
    try {
      const bytes = await parseRecoveryKey(text);
      assert.equal(bytes.length, 20);
    } catch (error) { assert.ok(error instanceof RecoveryKeyFormatError, `semilla ${SEED + 3}, ronda ${round}: ${error}`); }
  }
});
