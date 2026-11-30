import { test, expect } from "@playwright/test";
const password = "clave-maestra-ficticia-de-prueba";

test("una bóveda existente se sigue abriendo igual tras la migración al índice", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async (password) => {
    const { randomBytes, deriveKey, encryptVault } = await import("/vault.mjs");
    const salt = randomBytes(16);
    const vault = { version: 1, profile: { version: 1, username: "Josua" }, entries: [{ id: "legacy-1", site: "Sitio anterior", username: "demo@example.invalid", password: "ficticia", notes: "", category: "Personal", favorite: false, updatedAt: "2026-11-09T00:00:00Z" }] };
    localStorage.setItem("clavelocal.vault.v1", JSON.stringify(await encryptVault(await deriveKey(password, salt), vault, salt)));
    localStorage.setItem("clavelocal.profile.v1", JSON.stringify({ version: 1, username: "Josua" }));
  }, password);
  const seeded = await page.evaluate(() => localStorage.getItem("clavelocal.vault.v1"));
  await page.reload();
  await expect(page.locator("#authTitle")).toHaveText("Hola, Josua");
  await page.locator("#masterPassword").fill(password);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultGreeting")).toHaveText("Hola, Josua");
  const index = await page.evaluate(() => JSON.parse(localStorage.getItem("clavelocal.profiles.v1")));
  expect(index.profiles).toEqual([{ id: "main", name: "Josua" }]);
  expect(index.last).toBe("main");
  expect(await page.evaluate(() => localStorage.getItem("clavelocal.vault.v1"))).toBe(seeded);
});

test("una instalación nueva crea el perfil main en el índice", async ({ page }) => {
  await page.goto("/");
  await page.locator("#authUsername").fill("Ana");
  await page.locator("#masterPassword").fill(password);
  await page.locator("#confirmPassword").fill(password);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultGreeting")).toHaveText("Hola, Ana");
  const index = await page.evaluate(() => JSON.parse(localStorage.getItem("clavelocal.profiles.v1")));
  expect(index.profiles).toEqual([{ id: "main", name: "Ana" }]);
});

test("renderProfile no reescribe el índice cuando el nombre ya coincide", async ({ page }) => {
  await page.goto("/");
  await page.locator("#authUsername").fill("Ana");
  await page.locator("#masterPassword").fill(password);
  await page.locator("#confirmPassword").fill(password);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultGreeting")).toHaveText("Hola, Ana");
  await page.evaluate(() => {
    window.__indexWrites = 0;
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) { if (key === "clavelocal.profiles.v1") window.__indexWrites++; return original.call(this, key, value); };
  });
  await page.locator("#profileButton").click();
  await page.locator("#saveProfile").click();
  await expect(page.locator("#profileDialog")).not.toBeVisible();
  expect(await page.evaluate(() => window.__indexWrites)).toBe(0);
});
