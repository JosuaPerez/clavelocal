import { test, expect } from "@playwright/test";
const password = "solo-pruebas-favoritas-ficticia";

test("favoritas muestran su estado y eliminar usa un diálogo propio", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async (password) => {
    const { randomBytes, deriveKey, encryptVault } = await import("/core/vault.mjs");
    const salt = randomBytes(16);
    const entries = [0, 1].map((index) => ({ id: `e${index}`, site: `Sitio ${index}`, username: "a@example.invalid", password: "contraseña-ficticia", notes: "", category: "Personal", favorite: false, updatedAt: "2026-11-09T00:00:00Z" }));
    localStorage.setItem("clavelocal.vault.v1", JSON.stringify(await encryptVault(await deriveKey(password, salt), { version: 1, profile: { version: 1, username: "Perfil de prueba" }, entries }, salt)));
  }, password);
  await page.reload();
  await page.locator("#masterPassword").fill(password);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultView")).toBeVisible();

  const first = page.locator(".entry-card").first().locator(".favorite-toggle");
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await first.click();
  await expect(page.locator(".entry-card").first().locator(".favorite-toggle")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#toast")).toContainText("añadida a favoritas");
  await expect(page.locator("#favoriteCount")).toHaveText("1");

  let native = false;
  page.on("dialog", () => { native = true; });
  await page.locator(".entry-card").first().getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(page.locator("#confirmDialog")).toBeVisible();
  await expect(page.locator("#confirmTitle")).toContainText("Eliminar");
  await expect(page.locator("#confirmCancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#confirmDialog")).toBeHidden();
  await expect(page.locator(".entry-card")).toHaveCount(2);
  await page.locator(".entry-card").first().getByRole("button", { name: "Eliminar", exact: true }).click();
  await page.locator("#confirmOk").click();
  await expect(page.locator(".entry-card")).toHaveCount(1);
  expect(native).toBe(false);
});
