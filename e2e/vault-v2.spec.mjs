import { expect, test } from "@playwright/test";
import { openEnvelope, openWithRecovery } from "../src/core/vault.mjs";

const password = "clave-ficticia-formato-dos";
const next = "camino-luna-girasol-piedra";
// Fixed, fictitious recovery bytes so the test can check the recovery wrap survives.
const recovery = Array.from({ length: 20 }, (_, i) => (i * 29 + 7) & 255);

async function seedV2(page) {
  await page.goto("/");
  await page.evaluate(async ({ password, recovery }) => {
    const { createV2 } = await import("/core/vault.mjs");
    const entries = [{ id: "e1", site: "Sitio uno", username: "a@example.invalid", password: "contraseña-ficticia", notes: "", category: "Personal", favorite: false, updatedAt: "2026-11-09T00:00:00Z" }];
    const { envelope } = await createV2({ version: 1, profile: { version: 1, username: "Perfil v2" }, entries }, password, Uint8Array.from(recovery));
    localStorage.setItem("clavelocal.vault.v1", JSON.stringify(envelope));
  }, { password, recovery });
  await page.reload();
}

const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("clavelocal.vault.v1")));

async function unlock(page, secret) {
  await page.locator("#masterPassword").fill(secret);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultView")).toBeVisible();
}

test("una bóveda v2 se abre sin reescribirse y guardar conserva sus envolturas", async ({ page }) => {
  await seedV2(page);
  const before = await stored(page);
  await unlock(page, password);
  await expect(page.locator("#vaultGreeting")).toContainText("Hola, Perfil v2");
  await expect(page.locator("#entryList")).toContainText("Sitio uno");
  expect(await stored(page)).toEqual(before);

  await page.locator("#newEntryButton").click();
  await page.locator("#entrySite").fill("Sitio dos");
  await page.locator("#saveEntryButton").click();
  await expect(page.locator("#entryList")).toContainText("Sitio dos");
  const after = await stored(page);
  expect(after.format).toBe("clavelocal-v2");
  expect(after.wraps).toEqual(before.wraps);
  expect((await openWithRecovery(Uint8Array.from(recovery), after)).vault.entries.map((e) => e.site).sort()).toEqual(["Sitio dos", "Sitio uno"]);

  await page.locator("#lockButton").click();
  await unlock(page, password);
  await expect(page.locator("#entryList")).toContainText("Sitio dos");
});

test("cambiar la clave maestra en v2 solo reenvuelve: la recuperación sigue sirviendo", async ({ page }) => {
  await seedV2(page);
  const before = await stored(page);
  await unlock(page, password);
  await page.locator("#changeKeyButton").click();
  await page.locator("#currentKey").fill(password);
  await page.locator("#nextKey").fill(next);
  await page.locator("#confirmKey").fill(next);
  await page.locator("#saveChangeKey").click();
  await expect(page.locator("#changeKeyDialog")).toBeHidden();
  const after = await stored(page);
  expect(after.cipher).toEqual(before.cipher);
  expect(after.wraps.find((w) => w.type === "recovery")).toEqual(before.wraps.find((w) => w.type === "recovery"));
  expect((await openEnvelope(next, after)).vault.entries).toHaveLength(1);
  await expect(openEnvelope(password, after)).rejects.toThrow();
  expect((await openWithRecovery(Uint8Array.from(recovery), after)).vault.entries).toHaveLength(1);

  await page.locator("#lockButton").click();
  await unlock(page, next);
});

test("restaurar una copia v2 la guarda tal cual y avisa de su clave de recuperación", async ({ page }) => {
  await seedV2(page);
  const copy = JSON.stringify(await stored(page));
  await page.evaluate(() => localStorage.removeItem("clavelocal.vault.v1"));
  await page.reload();
  await page.locator("#authUsername").fill("Perfil nuevo");
  await page.locator("#masterPassword").fill("otra-clave-ficticia-larga");
  await page.locator("#confirmPassword").fill("otra-clave-ficticia-larga");
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultView")).toBeVisible();
  await page.locator("#lockButton").click();

  await page.locator("#importFile").setInputFiles({ name: "copia.json", mimeType: "application/json", buffer: Buffer.from(copy) });
  await page.locator("#importPassword").fill(password);
  await page.locator("#importForm button[type=submit]").click();
  await expect(page.locator("#confirmMessage")).toContainText("trae su propia clave de recuperación");
  await page.locator("#confirmOk").click();
  await expect(page.locator("#importDialog")).not.toBeVisible();
  expect(JSON.stringify(await stored(page))).toBe(copy);
  await unlock(page, password);
  await expect(page.locator("#entryList")).toContainText("Sitio uno");
});
