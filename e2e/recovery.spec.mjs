import { expect, test } from "@playwright/test";
import { openEnvelope, openVault, openWithRecovery } from "../src/core/vault.mjs";
import { parseRecoveryKey } from "../src/core/recovery-key.mjs";

const password = "clave-ficticia-recuperacion-larga";
const vaultKey = "clavelocal.vault.v1";

async function create(page) {
  await page.goto("/");
  await page.locator("#authUsername").fill("Perfil de prueba");
  await page.locator("#masterPassword").fill(password);
  await page.locator("#confirmPassword").fill(password);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultView")).toBeVisible();
  await page.locator("#newEntryButton").click();
  await page.locator("#entrySite").fill("Sitio de prueba");
  await page.locator("#saveEntryButton").click();
  await expect(page.locator("#entryList")).toContainText("Sitio de prueba");
}

const read = (page, key = vaultKey) => page.evaluate((key) => localStorage.getItem(key), key);

// Goes through the three steps and returns the key that was shown.
async function activate(page, { wrongFirst = false } = {}) {
  await page.locator("#recoveryButton").click();
  await expect(page.locator("#recoveryDialog")).toBeVisible();
  await page.locator("#recoveryPassword").fill(password);
  await page.locator("#recoveryGenerate").click();
  await expect(page.locator("#recoveryStepShow")).toBeVisible();
  const text = (await page.locator("#recoveryKeyText").textContent()).trim();
  expect(text).toMatch(/^(?:[0-9A-HJKMNP-TV-Z]{4}-){8}[0-9A-HJKMNP-TV-Z]$/);
  await page.locator("#recoveryShown").click();
  const groups = text.split("-");
  const index = async (id) => Number((await page.locator(`#${id}Label`).textContent()).match(/\d+/)[0]) - 1;
  const [a, b] = [await index("recoveryCheckA"), await index("recoveryCheckB")];
  if (wrongFirst) {
    await page.locator("#recoveryCheckA").fill(groups[a]);
    await page.locator("#recoveryCheckB").fill("ZZZZ" === groups[b] ? "YYYY" : "ZZZZ");
    await page.locator("#recoveryConfirm").click();
    await expect(page.locator("#recoveryConfirmError")).toContainText("no coinciden");
    await page.locator("#recoveryBack").click();
    await expect(page.locator("#recoveryKeyText")).toHaveText(text);
    await page.locator("#recoveryShown").click();
  }
  await page.locator("#recoveryCheckA").fill(groups[a].toLowerCase());
  await page.locator("#recoveryCheckB").fill(groups[b]);
  await page.locator("#recoveryConfirm").click();
  await expect(page.locator("#recoveryDialog")).toBeHidden();
  return text;
}

test("activar la recuperación pasa a v2, guarda la copia v1 y la clave abre la bóveda", async ({ page }) => {
  await create(page);
  const v1 = JSON.parse(await read(page));
  await page.locator("#recoveryButton").click();
  await expect(page.locator("#recoveryStatus")).toContainText("No tienes clave de recuperación");
  await page.locator("#recoveryPassword").fill("clave-incorrecta-ficticia");
  await page.locator("#recoveryGenerate").click();
  await expect(page.locator("#recoveryError")).toContainText("No se pudo verificar");
  await expect(page.locator("#recoveryStepShow")).toBeHidden();
  await page.locator("#recoveryCancel").click();
  expect(JSON.parse(await read(page))).toEqual(v1);

  const text = await activate(page, { wrongFirst: true });
  await expect(page.locator("#toast")).toContainText("Clave de recuperación activada");
  const v2 = JSON.parse(await read(page));
  expect(v2.format).toBe("clavelocal-v2");
  expect(v2.wraps.map((w) => w.type).sort()).toEqual(["master", "recovery"]);
  expect((await openWithRecovery(await parseRecoveryKey(text), v2)).vault.entries[0].site).toBe("Sitio de prueba");
  expect((await openEnvelope(password, v2)).vault.entries).toHaveLength(1);
  // The key is never written to storage in any form.
  const everything = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  expect(everything).not.toContain(text);
  expect(everything).not.toContain(text.replace(/-/g, ""));

  const backup = JSON.parse(await read(page, `${vaultKey}.v1-backup`));
  expect(backup.format).toBe("clavelocal-v1-backup");
  expect(backup.envelope).toEqual(v1);
  expect((await openVault(password, backup.envelope)).vault.entries).toHaveLength(1);

  await page.locator("#recoveryButton").click();
  await expect(page.locator("#recoveryStatus")).toContainText("está activa");
  await expect(page.locator("#recoveryV1Backup")).toBeVisible();
  await expect(page.locator("#recoveryKeyText")).toHaveText("");
  const download = page.waitForEvent("download");
  await page.locator("#recoveryV1Download").click();
  expect((await download).suggestedFilename()).toMatch(/formato-anterior/);
  await page.locator("#recoveryV1Delete").click();
  await page.locator("#confirmOk").click();
  await expect(page.locator("#recoveryV1Backup")).toBeHidden();
  expect(await read(page, `${vaultKey}.v1-backup`)).toBeNull();
  await page.locator("#recoveryCancel").click();

  await page.locator("#lockButton").click();
  await page.locator("#masterPassword").fill(password);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#entryList")).toContainText("Sitio de prueba");
});

test("generar otra clave invalida la anterior y desactivar quita la envoltura", async ({ page }) => {
  await create(page);
  const first = await activate(page);
  const second = await activate(page);
  expect(second).not.toBe(first);
  const v2 = JSON.parse(await read(page));
  await expect(openWithRecovery(await parseRecoveryKey(first), v2)).rejects.toThrow();
  expect((await openWithRecovery(await parseRecoveryKey(second), v2)).vault.entries).toHaveLength(1);

  await page.locator("#exportButton").click();
  await expect(page.locator("#toast")).toContainText("0.8.0 o posterior");

  await page.locator("#recoveryButton").click();
  await page.locator("#recoveryPassword").fill(password);
  await page.locator("#recoveryDisable").click();
  await expect(page.locator("#confirmDialog")).toBeVisible();
  await page.locator("#confirmOk").click();
  await expect(page.locator("#recoveryDialog")).toBeHidden();
  const off = JSON.parse(await read(page));
  expect(off.wraps.map((w) => w.type)).toEqual(["master"]);
  await expect(openWithRecovery(await parseRecoveryKey(second), off)).rejects.toThrow();
  expect((await openEnvelope(password, off)).vault.entries).toHaveLength(1);
});

test("bloquear con la clave a la vista la olvida y no guarda nada", async ({ page }) => {
  await create(page);
  const before = await read(page);
  await page.locator("#recoveryButton").click();
  await page.locator("#recoveryPassword").fill(password);
  await page.locator("#recoveryGenerate").click();
  await expect(page.locator("#recoveryStepShow")).toBeVisible();
  await page.evaluate(() => { window.printed = 0; window.print = () => { window.printed += 1; }; });
  await page.locator("#recoveryPrint").click();
  expect(await page.evaluate(() => window.printed)).toBe(1);
  // Only the key sheet prints until the print job reports it is done.
  expect(await page.evaluate(() => document.body.classList.contains("print-recovery"))).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  expect(await page.evaluate(() => document.body.classList.contains("print-recovery"))).toBe(false);
  // The modal covers the lock button; an auto-lock reaches the same code path.
  await page.evaluate(() => document.querySelector("#lockButton").click());
  await expect(page.locator("#welcomeView")).toBeVisible();
  await expect(page.locator("#recoveryDialog")).toBeHidden();
  await expect(page.locator("#recoveryKeyText")).toHaveText("");
  expect(await read(page)).toBe(before);
  expect(await read(page, `${vaultKey}.v1-backup`)).toBeNull();
});

test("olvidé mi clave: la clave de recuperación abre, obliga a fijar una clave nueva y deja de servir", async ({ page }) => {
  await create(page);
  await page.locator("#lockButton").click();
  await expect(page.locator("#forgotKeyButton")).toBeHidden();
  await page.locator("#masterPassword").fill(password);
  await page.locator("#authSubmit").click();
  const text = await activate(page);
  const before = await read(page);
  await page.locator("#lockButton").click();
  await expect(page.locator("#forgotKeyButton")).toBeVisible();

  await page.locator("#forgotKeyButton").click();
  await page.locator("#forgotKey").fill(text.slice(0, -1) + (text.at(-1) === "0" ? "1" : "0"));
  await page.locator("#forgotKeySubmit").click();
  await expect(page.locator("#forgotKeyError")).toContainText("no está bien escrita");
  const other = await page.evaluate(async () => {
    const { formatRecoveryKey, generateRecoveryBytes } = await import("/core/recovery-key.mjs");
    return formatRecoveryKey(generateRecoveryBytes());
  });
  await page.locator("#forgotKey").fill(other);
  await page.locator("#forgotKeySubmit").click();
  await expect(page.locator("#forgotKeyError")).toContainText("No se pudo abrir");
  await expect(page.locator("#forgotStepNew")).toBeHidden();

  // Closing after a correct key opens nothing and writes nothing.
  await page.locator("#forgotKey").fill(text.toLowerCase().replace(/-/g, " "));
  await page.locator("#forgotKeySubmit").click();
  await expect(page.locator("#forgotStepNew")).toBeVisible();
  await page.locator("#forgotNewCancel").click();
  await expect(page.locator("#vaultView")).toBeHidden();
  expect(await read(page)).toBe(before);

  await page.locator("#forgotKeyButton").click();
  await page.locator("#forgotKey").fill(text);
  await page.locator("#forgotKeySubmit").click();
  await expect(page.locator("#forgotStepNew")).toBeVisible();
  await page.locator("#forgotNewKey").fill("passwordpassword");
  await page.locator("#forgotConfirmKey").fill("passwordpassword");
  await page.locator("#forgotNewSubmit").click();
  await expect(page.locator("#forgotNewError")).not.toBeEmpty();
  const fresh = "faro-nube-camino-ficticio-nuevo";
  await page.locator("#forgotNewKey").fill(fresh);
  await page.locator("#forgotConfirmKey").fill("otra-cosa-distinta");
  await page.locator("#forgotNewSubmit").click();
  await expect(page.locator("#forgotNewError")).toContainText("no coinciden");
  await page.locator("#forgotConfirmKey").fill(fresh);
  await page.locator("#forgotNewSubmit").click();

  await expect(page.locator("#vaultView")).toBeVisible();
  await expect(page.locator("#entryList")).toContainText("Sitio de prueba");
  await expect(page.locator("#confirmDialog")).toBeVisible();
  await page.locator("#confirmCancel").click();
  await expect(page.locator("#rekeyRecovery")).toBeVisible();
  await expect(page.locator("#rekeyRecoveryNote")).toContainText("clave de recuperación que acabas de usar");
  await expect(page.locator("#rekeyDeletePrevious")).toBeEnabled();

  const after = JSON.parse(await read(page));
  expect(after.wraps.map((w) => w.type)).toEqual(["master"]);
  expect((await openEnvelope(fresh, after)).vault.entries).toHaveLength(1);
  await expect(openEnvelope(password, after)).rejects.toThrow();
  await expect(openWithRecovery(await parseRecoveryKey(text), after)).rejects.toThrow();
  expect(await read(page, `${vaultKey}.previous`)).toBe(before);

  await page.locator("#lockButton").click();
  await expect(page.locator("#forgotKeyButton")).toBeHidden();
  await page.locator("#masterPassword").fill(fresh);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#entryList")).toContainText("Sitio de prueba");
});

test("tras recuperar se puede generar otra clave al momento", async ({ page }) => {
  await create(page);
  const text = await activate(page);
  await page.locator("#lockButton").click();
  await page.locator("#forgotKeyButton").click();
  await page.locator("#forgotKey").fill(text);
  await page.locator("#forgotKeySubmit").click();
  const fresh = "faro-nube-camino-ficticio-nuevo";
  await page.locator("#forgotNewKey").fill(fresh);
  await page.locator("#forgotConfirmKey").fill(fresh);
  await page.locator("#forgotNewSubmit").click();
  await page.locator("#confirmOk").click();
  await expect(page.locator("#recoveryDialog")).toBeVisible();
  await page.locator("#recoveryPassword").fill(fresh);
  await page.locator("#recoveryGenerate").click();
  await expect(page.locator("#recoveryStepShow")).toBeVisible();
  const second = (await page.locator("#recoveryKeyText").textContent()).trim();
  expect(second).not.toBe(text);
});

test("si no se puede guardar la bóveda v2, sigue en v1 y no queda copia en formato anterior", async ({ page }) => {
  await create(page);
  const before = await read(page);
  await page.locator("#recoveryButton").click();
  await page.locator("#recoveryPassword").fill(password);
  await page.locator("#recoveryGenerate").click();
  await expect(page.locator("#recoveryStepShow")).toBeVisible();
  const text = (await page.locator("#recoveryKeyText").textContent()).trim();
  await page.locator("#recoveryShown").click();
  const groups = text.split("-");
  const index = async (id) => Number((await page.locator(`#${id}Label`).textContent()).match(/\d+/)[0]) - 1;
  await page.locator("#recoveryCheckA").fill(groups[await index("recoveryCheckA")]);
  await page.locator("#recoveryCheckB").fill(groups[await index("recoveryCheckB")]);
  // Simulate a full storage only for the vault itself.
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) { if (name === key) throw new DOMException("quota", "QuotaExceededError"); return original.call(this, name, value); };
  }, vaultKey);
  await page.locator("#recoveryConfirm").click();
  await expect(page.locator("#recoveryConfirmError")).toContainText("No se pudo guardar");
  expect(await read(page)).toBe(before);
  expect(await read(page, `${vaultKey}.v1-backup`)).toBeNull();
});
