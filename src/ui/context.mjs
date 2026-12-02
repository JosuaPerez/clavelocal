// Shared state, DOM lookups and the vault write path used by every UI module.
import { MAIN_ID, profileKeys } from "../core/profiles.mjs";
import { sealEnvelope, VaultStore } from "../core/vault.mjs";

// The shared mutable state lives in one object: imported bindings cannot be reassigned.
export const ctx = {
  store: new VaultStore(localStorage, profileKeys(MAIN_ID).vault),
  busy: false,
  session: 0,
};

export const PAGE_SIZE = 10;

export const state = {
  profileId: MAIN_ID,
  adding: false,
  key: null,
  vault: { version: 1, entries: [] },
  filter: "all",
  page: 1,
  // What a save needs to encrypt again: the format plus its key material. `key` stays the unlocked flag.
  keys: null,
  demo: false,
};

export const $ = (selector) => document.querySelector(selector);

export const $$ = (selector) => [...document.querySelectorAll(selector)];

export const elements = {
  welcomeView: $("#welcomeView"), vaultView: $("#vaultView"), lockButton: $("#lockButton"),
  authForm: $("#authForm"), masterPassword: $("#masterPassword"), confirmPassword: $("#confirmPassword"),
  confirmGroup: $("#confirmGroup"), authKicker: $("#authKicker"), authTitle: $("#authTitle"),
  authDescription: $("#authDescription"), authSubmit: $("#authSubmit"), authError: $("#authError"),
  allCount: $("#allCount"), favoriteCount: $("#favoriteCount"), categoryNav: $("#categoryNav"),
  searchInput: $("#searchInput"), entryList: $("#entryList"), emptyState: $("#emptyState"),
  entryDialog: $("#entryDialog"), entryForm: $("#entryForm"), entryDialogTitle: $("#entryDialogTitle"),
  entryId: $("#entryId"), entrySite: $("#entrySite"), entryUsername: $("#entryUsername"),
  entryCategory: $("#entryCategory"), entryPassword: $("#entryPassword"), entryNotes: $("#entryNotes"),
  entryError: $("#entryError"), entryStrengthLabel: $("#entryStrengthLabel"),
  generatorDialog: $("#generatorDialog"), generatedPassword: $("#generatedPassword"),
  passwordLength: $("#passwordLength"), lengthValue: $("#lengthValue"), generatorStrengthFill: $("#generatorStrengthFill"),
  generatorStrengthLabel: $("#generatorStrengthLabel"), toast: $("#toast"), importFile: $("#importFile"),
};

export function activeKeys() {
  return profileKeys(state.profileId);
}

export function getStoredVault() {
  return ctx.store.read();
}

export async function withStorageLock(operation, target = ctx.store) {
  if (!navigator.locks) throw new Error("Este navegador no permite guardar de forma segura. Utiliza una versión actual de Edge, Chrome o Firefox.");
  return navigator.locks.request(target.storageKey, operation);
}

export async function persistVault(next) {
  if (!state.key || ctx.busy) throw new Error("Hay otra operación en curso o la bóveda está bloqueada.");
  ctx.busy = true;
  const generation = ctx.session;
  const target = ctx.store;
  try {
    const encrypted = await sealEnvelope(state.keys, next);
    await withStorageLock(() => {
      if (generation !== ctx.session || !state.key || target !== ctx.store) throw new Error("La bóveda se bloqueó antes de guardar. Vuelve a abrirla.");
      target.commit(encrypted);
    }, target);
    if (generation !== ctx.session || !state.key) throw new Error("La bóveda se bloqueó durante el guardado. Vuelve a abrirla para comprobar los cambios.");
    state.vault = next;
  } finally { ctx.busy = false; }
}
