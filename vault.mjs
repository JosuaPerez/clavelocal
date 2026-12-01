// Vault format v1 remains readable; new vaults use a stronger work factor.
import { validateProfile } from "./profile.mjs";
import { validateSettings } from "./settings.mjs";
export const ITERATIONS = 600000;
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const STORAGE_KEY = "clavelocal.vault.v1";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
export const randomBytes = (length) => crypto.getRandomValues(new Uint8Array(length));
const encode = (bytes) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
export const decode = (value) => {
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error("Base64 no válido");
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
};

export const FORMAT_V1 = "clavelocal-v1";
export const FORMAT_V2 = "clavelocal-v2";
const DATA_AAD_V2 = "clavelocal:v2";
const WRAP_AAD = { master: "clavelocal:v2:wrap:master", recovery: "clavelocal:v2:wrap:recovery" };
const RECOVERY_INFO = "clavelocal:v2:recovery";
const DATA_KEY_BYTES = 32;
const WRAPPED_KEY_BYTES = DATA_KEY_BYTES + 16;
const keysOf = (value) => (value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value).sort().join(",") : "");

// v2 is checked strictly before any key is derived: exact fields, one master wrap, at most one recovery wrap.
function validateWrap(wrap) {
  if (keysOf(wrap) !== "data,iv,kdf,type") throw new Error("Envoltura no válida");
  if (wrap.type === "master") {
    if (keysOf(wrap.kdf) !== "iterations,name,salt" || wrap.kdf.name !== "PBKDF2-SHA256" || wrap.kdf.iterations !== ITERATIONS) throw new Error("Envoltura no válida");
  } else if (wrap.type === "recovery") {
    if (keysOf(wrap.kdf) !== "name,salt" || wrap.kdf.name !== "HKDF-SHA256") throw new Error("Envoltura no válida");
  } else throw new Error("Envoltura no válida");
  if (decode(wrap.kdf.salt).length !== 16 || decode(wrap.iv).length !== 12 || decode(wrap.data).length !== WRAPPED_KEY_BYTES) throw new Error("Envoltura dañada");
}

function validateEnvelopeV2(value) {
  if (keysOf(value) !== "cipher,format,wraps" || keysOf(value.cipher) !== "data,iv,name" || value.cipher.name !== "AES-256-GCM") throw new Error("Formato o parámetros no compatibles");
  if (!Array.isArray(value.wraps) || value.wraps.length < 1 || value.wraps.length > 2) throw new Error("Formato o parámetros no compatibles");
  // Size first, so an oversized field is rejected before any of it is decoded.
  if (JSON.stringify(value).length > MAX_FILE_BYTES) throw new Error("Copia dañada o demasiado grande");
  for (const wrap of value.wraps) validateWrap(wrap);
  const types = value.wraps.map((wrap) => wrap.type);
  if (!types.includes("master") || new Set(types).size !== types.length) throw new Error("Formato o parámetros no compatibles");
  if (decode(value.cipher.iv).length !== 12 || decode(value.cipher.data).length < 16) throw new Error("Copia dañada o demasiado grande");
  return value;
}

export function validateEnvelope(value) {
  if (value?.format === FORMAT_V2) return validateEnvelopeV2(value);
  if (!value || value.format !== "clavelocal-v1" || value.kdf?.name !== "PBKDF2-SHA256" || value.cipher?.name !== "AES-256-GCM" || ![310000, ITERATIONS].includes(value.kdf.iterations)) throw new Error("Formato o parámetros no compatibles");
  if (JSON.stringify(value).length > MAX_FILE_BYTES || decode(value.kdf.salt).length !== 16 || decode(value.cipher.iv).length !== 12 || decode(value.cipher.data).length < 16) throw new Error("Copia dañada o demasiado grande");
  return value;
}

export function validateVault(value) {
  if (value?.version !== 1 || !Array.isArray(value.entries) || value.entries.length > 5000) throw new Error("Bóveda no válida");
  if (value.profile !== undefined) validateProfile(value.profile);
  if (value.settings !== undefined) validateSettings(value.settings);
  const ids = new Set();
  for (const entry of value.entries) {
    if (!entry || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) || typeof entry.favorite !== "boolean") throw new Error("Entrada no válida");
    for (const [field, max] of Object.entries({ id: 100, site: 80, username: 120, category: 40, password: 4096, notes: 500, updatedAt: 40 })) {
      if (typeof entry[field] !== "string" || entry[field].length > max) throw new Error("Campo no válido");
    }
    if (!entry.site || !entry.password || !["Personal", "Trabajo", "Finanzas", "Redes", "Otros"].includes(entry.category)) throw new Error("Entrada incompleta");
    ids.add(entry.id);
  }
  return value;
}

export async function deriveKey(password, salt, iterations = ITERATIONS) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptVault(key, vault, salt, iterations = ITERATIONS) {
  validateVault(vault);
  const iv = randomBytes(12);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode("clavelocal:v1") }, key, encoder.encode(JSON.stringify(vault)));
  const result = { format: "clavelocal-v1", kdf: { name: "PBKDF2-SHA256", iterations, salt: encode(salt) }, cipher: { name: "AES-256-GCM", iv: encode(iv), data: encode(new Uint8Array(data)) } };
  return validateEnvelope(result);
}

export async function openVault(password, envelope) {
  validateEnvelope(envelope);
  if (envelope.format === FORMAT_V2) throw new Error("Usa openEnvelope para abrir el formato v2.");
  const key = await deriveKey(password, decode(envelope.kdf.salt), envelope.kdf.iterations);
  const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(envelope.cipher.iv), additionalData: encoder.encode("clavelocal:v1") }, key, decode(envelope.cipher.data));
  return { key, vault: validateVault(JSON.parse(decoder.decode(data))) };
}

// ---- Format v2: a random data key encrypts the vault and is wrapped once per way of opening it. ----
// The raw data key only exists inside these functions; sessions keep a non-extractable CryptoKey.

const importDataKey = (raw) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

async function recoveryWrapKey(recoveryBytes, salt) {
  const material = await crypto.subtle.importKey("raw", recoveryBytes, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: encoder.encode(RECOVERY_INFO) }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function makeWrap(type, secret, raw) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const kdf = type === "master" ? { name: "PBKDF2-SHA256", iterations: ITERATIONS, salt: encode(salt) } : { name: "HKDF-SHA256", salt: encode(salt) };
  const wrapKey = type === "master" ? await deriveKey(secret, salt, ITERATIONS) : await recoveryWrapKey(secret, salt);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(WRAP_AAD[type]) }, wrapKey, raw);
  return { type, kdf, iv: encode(iv), data: encode(new Uint8Array(data)) };
}

async function unwrap(envelope, type, secret) {
  const wrap = envelope.wraps.find((item) => item.type === type);
  if (!wrap) throw new Error("La bóveda no tiene esa forma de apertura.");
  const salt = decode(wrap.kdf.salt);
  const wrapKey = type === "master" ? await deriveKey(secret, salt, wrap.kdf.iterations) : await recoveryWrapKey(secret, salt);
  const raw = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(wrap.iv), additionalData: encoder.encode(WRAP_AAD[type]) }, wrapKey, decode(wrap.data)));
  if (raw.length !== DATA_KEY_BYTES) { raw.fill(0); throw new Error("Envoltura no válida"); }
  return raw;
}

async function sealV2(dataKey, vault, wraps) {
  validateVault(vault);
  const iv = randomBytes(12);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(DATA_AAD_V2) }, dataKey, encoder.encode(JSON.stringify(vault)));
  return validateEnvelope({ format: FORMAT_V2, cipher: { name: "AES-256-GCM", iv: encode(iv), data: encode(new Uint8Array(data)) }, wraps });
}

async function decryptV2(dataKey, envelope) {
  const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(envelope.cipher.iv), additionalData: encoder.encode(DATA_AAD_V2) }, dataKey, decode(envelope.cipher.data));
  return validateVault(JSON.parse(decoder.decode(data)));
}

// Opens either format with the master password. `keys` is what a session needs to save again.
export async function openEnvelope(password, envelope) {
  validateEnvelope(envelope);
  if (envelope.format !== FORMAT_V2) {
    const { key, vault } = await openVault(password, envelope);
    return { vault, keys: { format: FORMAT_V1, key, salt: decode(envelope.kdf.salt), iterations: envelope.kdf.iterations } };
  }
  const raw = await unwrap(envelope, "master", password);
  try {
    const key = await importDataKey(raw);
    return { vault: await decryptV2(key, envelope), keys: { format: FORMAT_V2, key, wraps: envelope.wraps } };
  } finally { raw.fill(0); }
}

// Encrypts the vault again with the session keys, keeping the same wraps for v2.
export async function sealEnvelope(keys, vault) {
  if (keys?.format === FORMAT_V2) return sealV2(keys.key, vault, keys.wraps);
  return encryptVault(keys.key, vault, keys.salt, keys.iterations);
}

// Builds a v2 envelope with a fresh data key: a master wrap and, when given, a recovery wrap.
export async function createV2(vault, password, recoveryBytes = null) {
  const raw = randomBytes(DATA_KEY_BYTES);
  try {
    const wraps = [await makeWrap("master", password, raw)];
    if (recoveryBytes) wraps.push(await makeWrap("recovery", recoveryBytes, raw));
    const key = await importDataKey(raw);
    const envelope = await sealV2(key, vault, wraps);
    return { envelope, keys: { format: FORMAT_V2, key, wraps } };
  } finally { raw.fill(0); }
}

// Changing the master password only rewraps the data key: the vault data and the recovery wrap stay.
export async function rewrapMaster(envelope, current, next) {
  validateEnvelope(envelope);
  if (envelope.format !== FORMAT_V2) throw new Error("Solo el formato v2 se reenvuelve.");
  const raw = await unwrap(envelope, "master", current);
  try {
    const master = await makeWrap("master", next, raw);
    const wraps = [master, ...envelope.wraps.filter((wrap) => wrap.type !== "master")];
    const result = validateEnvelope({ ...envelope, wraps });
    return { envelope: result, keys: { format: FORMAT_V2, key: await importDataKey(raw), wraps } };
  } finally { raw.fill(0); }
}

// Opens a v2 envelope with the recovery key. The caller must set a new master password right away.
export async function openWithRecovery(recoveryBytes, envelope) {
  validateEnvelope(envelope);
  if (envelope.format !== FORMAT_V2) throw new Error("Esta bóveda no tiene clave de recuperación.");
  const raw = await unwrap(envelope, "recovery", recoveryBytes);
  try { return { vault: await decryptV2(await importDataKey(raw), envelope) }; }
  finally { raw.fill(0); }
}

export const envelopeHasRecovery = (envelope) => envelope?.format === FORMAT_V2 && envelope.wraps.some((wrap) => wrap.type === "recovery");

export class StorageWriteError extends Error {
  constructor(backupRecoveryFailed = false) {
    super(backupRecoveryFailed
      ? "No se pudo guardar. La bóveda principal sigue intacta, pero no se pudo restaurar la copia anterior. Exporta una copia cifrada."
      : "No se pudo guardar. La bóveda y su copia anterior se conservan. Revisa el espacio disponible.");
    this.name = "StorageWriteError";
    this.backupRecoveryFailed = backupRecoveryFailed;
  }
}

// Compare and replace under a cross-tab Web Lock. A stale tab cannot overwrite changes.
export class VaultStore {
  constructor(storage, storageKey = STORAGE_KEY) { this.storage = storage; this.storageKey = storageKey; this.backupKey = `${storageKey}.previous`; this.expected = undefined; }
  read() {
    const raw = this.storage.getItem(this.storageKey);
    this.expected = raw;
    return raw === null ? null : validateEnvelope(JSON.parse(raw));
  }
  currentEnvelope() {
    if (this.expected == null) throw new Error("No hay una bóveda abierta para cambiar la clave.");
    return validateEnvelope(JSON.parse(this.expected));
  }
  matchesCurrent() {
    return this.expected !== undefined && this.storage.getItem(this.storageKey) === this.expected;
  }
  removePreviousBackup(expectedBackup) {
    if (typeof expectedBackup !== "string" || !this.matchesCurrent() || this.storage.getItem(this.backupKey) !== expectedBackup) {
      throw new Error("La copia anterior cambió. Se conservó la copia que está guardada ahora.");
    }
    this.storage.removeItem(this.backupKey);
  }
  commit(envelope) {
    validateEnvelope(envelope);
    if (!this.matchesCurrent()) throw new Error("La bóveda cambió en otra ventana. Bloquea y vuelve a abrir antes de guardar.");
    const raw = JSON.stringify(envelope);
    const previousBackup = this.storage.getItem(this.backupKey);
    const prior = this.expected;
    let rotated = false;
    // localStorage writes are individually atomic, but the pair is not a transaction.
    if (this.expected !== null) {
      let validPrevious = false;
      try { validateEnvelope(JSON.parse(this.expected)); validPrevious = true; } catch { /* Preserve an older valid backup when the primary file is malformed. */ }
      if (validPrevious) {
        try { this.storage.setItem(this.backupKey, this.expected); rotated = true; }
        catch { throw new StorageWriteError(); }
      }
    }
    try { this.storage.setItem(this.storageKey, raw); }
    catch {
      if (rotated) {
        try {
          if (previousBackup === null) this.storage.removeItem(this.backupKey);
          else this.storage.setItem(this.backupKey, previousBackup);
        } catch { throw new StorageWriteError(true); }
      }
      throw new StorageWriteError();
    }
    this.expected = raw;
    return rotated ? prior : null;
  }
}
