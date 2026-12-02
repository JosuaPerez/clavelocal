import { STORAGE_KEY, randomBytes } from "./vault.mjs";
import { PROFILE_KEY, readCachedProfile, normalizeUsername } from "./profile.mjs";

export const PROFILES_KEY = "clavelocal.profiles.v1";
export const MAX_PROFILES = 10;
export const MAIN_ID = "main";

const ID_PATTERN = /^[0-9a-f]{8}$/;
const VAULT_KEY_PATTERN = /^clavelocal\.vault\.v1\.([0-9a-f]{8})$/;
const isValidId = (id) => typeof id === "string" && (id === MAIN_ID || ID_PATTERN.test(id));

// Every storage key is derived from the id; the stored index never supplies keys.
export function profileKeys(id) {
  if (!isValidId(id)) throw new Error("Identificador de usuario no válido.");
  const suffix = id === MAIN_ID ? "" : `.${id}`;
  return {
    vault: `${STORAGE_KEY}${suffix}`,
    previous: `${STORAGE_KEY}${suffix}.previous`,
    // The last v1 envelope, kept unrotated when the recovery key moves the vault to v2.
    v1Backup: `${STORAGE_KEY}${suffix}.v1-backup`,
    lastExport: `clavelocal.last-export.v1${suffix}`,
    lockReviewed: `clavelocal.first-steps.lock.v1${suffix}`,
    healthReviewed: `clavelocal.first-steps.health.v1${suffix}`,
    dismissed: `clavelocal.first-steps.dismissed.v1${suffix}`
  };
}

function validName(name) {
  try { return normalizeUsername(name); } catch { return null; }
}

// Returns a sanitized index or null when the stored value is not usable at all.
function validateIndex(value) {
  if (!value || typeof value !== "object" || value.version !== 1 || !Array.isArray(value.profiles)) return null;
  const seen = new Set();
  const profiles = [];
  for (const entry of value.profiles) {
    if (!entry || typeof entry !== "object" || !isValidId(entry.id) || seen.has(entry.id)) continue;
    if (profiles.length >= MAX_PROFILES) break;
    seen.add(entry.id);
    profiles.push({ id: entry.id, name: validName(entry.name) ?? `Perfil ${profiles.length + 1}` });
  }
  const last = typeof value.last === "string" && seen.has(value.last) ? value.last : null;
  return { profiles, lastId: last };
}

// Ids of the vaults actually stored: the legacy key is main, the rest match the 8-hex pattern.
// `.previous` copies never count as a user on their own.
function storedVaultIds(storage) {
  const ids = [];
  for (let i = 0; i < storage.length; i++) {
    const match = VAULT_KEY_PATTERN.exec(storage.key(i) ?? "");
    if (match && !ids.includes(match[1])) ids.push(match[1]);
  }
  ids.sort();
  if (storage.getItem(STORAGE_KEY) !== null) ids.unshift(MAIN_ID);
  return ids;
}

const nameTaken = (profiles, name) => profiles.some((p) => p.name.toLowerCase() === name.toLowerCase());

function placeholderName(profiles) {
  for (let n = profiles.length + 1; ; n++) if (!nameTaken(profiles, `Perfil ${n}`)) return `Perfil ${n}`;
}

// Adds every stored vault the index lacks, so a lost or altered index never hides a user.
// Deleting a user removes its vault keys before rewriting the index, so this never revives it.
function mergeStoredVaults(storage, index) {
  for (const id of storedVaultIds(storage)) {
    if (index.profiles.length >= MAX_PROFILES) break;
    if (index.profiles.some((p) => p.id === id)) continue;
    let name = id === MAIN_ID ? validName(readCachedProfile(storage)?.username) : null;
    if (name && nameTaken(index.profiles, name)) name = null;
    index.profiles.push({ id, name: name ?? placeholderName(index.profiles) });
  }
  return index;
}

function persist(storage, index) {
  storage.setItem(PROFILES_KEY, JSON.stringify({ version: 1, last: index.lastId, profiles: index.profiles }));
}

export function loadProfiles(storage) {
  let index = null;
  let raw = null;
  try {
    raw = storage.getItem(PROFILES_KEY);
    if (raw !== null) index = validateIndex(JSON.parse(raw));
  } catch { index = null; }
  index = mergeStoredVaults(storage, index ?? { profiles: [], lastId: null });
  // A fresh install with nothing to index leaves the storage untouched.
  if (raw === null && index.profiles.length === 0) return index;
  const serialized = JSON.stringify({ version: 1, last: index.lastId, profiles: index.profiles });
  if (raw === serialized) return index;
  try { persist(storage, index); } catch { /* A failed cache write never blocks the app. */ }
  return index;
}

export class DuplicateNameError extends Error {
  constructor() { super("Ya existe un usuario con ese nombre."); }
}

function checkName(profiles, name, ownId) {
  const clean = normalizeUsername(name);
  if (profiles.some((p) => p.id !== ownId && p.name.toLowerCase() === clean.toLowerCase())) throw new DuplicateNameError();
  return clean;
}

function newId(storage, profiles) {
  for (;;) {
    const id = [...randomBytes(4)].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (!profiles.some((p) => p.id === id) && storage.getItem(profileKeys(id).vault) === null) return id;
  }
}

export function addProfile(storage, name) {
  const index = loadProfiles(storage);
  const clean = checkName(index.profiles, name, null);
  if (index.profiles.length >= MAX_PROFILES) throw new Error("Puedes tener hasta 10 usuarios.");
  const id = index.profiles.length === 0 ? MAIN_ID : newId(storage, index.profiles);
  const profile = { id, name: clean };
  index.profiles.push(profile);
  persist(storage, index);
  return { ...profile };
}

export function renameProfile(storage, id, name) {
  const index = loadProfiles(storage);
  const profile = index.profiles.find((p) => p.id === id);
  if (!profile) throw new Error("Usuario no encontrado.");
  profile.name = checkName(index.profiles, name, id);
  persist(storage, index);
  return { ...profile };
}

export function removeProfile(storage, id) {
  const keys = profileKeys(id);
  const index = loadProfiles(storage);
  for (const key of Object.values(keys)) storage.removeItem(key);
  if (id === MAIN_ID) storage.removeItem(PROFILE_KEY);
  index.profiles = index.profiles.filter((p) => p.id !== id);
  if (index.lastId === id) index.lastId = null;
  persist(storage, index);
}

export function setLastProfile(storage, id) {
  profileKeys(id);
  const index = loadProfiles(storage);
  index.lastId = index.profiles.some((p) => p.id === id) ? id : null;
  persist(storage, index);
}
