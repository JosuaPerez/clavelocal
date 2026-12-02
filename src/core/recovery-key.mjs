// Recovery key: 160 random bits shown as Crockford base32 in groups of four, plus one check character.
// The key itself is never stored; only the wrap it opens is.
export const RECOVERY_BYTES = 20;
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const BODY_CHARS = (RECOVERY_BYTES * 8) / 5;

export class RecoveryKeyFormatError extends Error {
  constructor() {
    super("Esa clave de recuperación no está bien escrita. Revisa cada grupo de caracteres.");
    this.name = "RecoveryKeyFormatError";
  }
}

export const generateRecoveryBytes = () => crypto.getRandomValues(new Uint8Array(RECOVERY_BYTES));

function toBase32(bytes) {
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  return out;
}

function fromBase32(text) {
  let bits = 0, value = 0;
  const out = [];
  for (const char of text) {
    value = ((value << 5) | ALPHABET.indexOf(char)) & 0xffff;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Uint8Array.from(out);
}

// The check character catches typos (31 in 32 random errors). It reveals nothing about any vault.
async function checkChar(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return ALPHABET[digest[0] >>> 3];
}

export async function formatRecoveryKey(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== RECOVERY_BYTES) throw new Error("Clave de recuperación no válida");
  const text = toBase32(bytes) + await checkChar(bytes);
  return text.match(/.{1,4}/g).join("-");
}

// Accepts lower case, spaces and dashes, and the usual look-alikes (O for 0, I and L for 1).
export function normalizeRecoveryKey(text) {
  return String(text ?? "").toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
}

export async function parseRecoveryKey(text) {
  const clean = normalizeRecoveryKey(text);
  if (clean.length !== BODY_CHARS + 1 || [...clean].some((char) => !ALPHABET.includes(char))) throw new RecoveryKeyFormatError();
  const bytes = fromBase32(clean.slice(0, BODY_CHARS));
  if (bytes.length !== RECOVERY_BYTES || await checkChar(bytes) !== clean[BODY_CHARS]) { bytes.fill(0); throw new RecoveryKeyFormatError(); }
  return bytes;
}
