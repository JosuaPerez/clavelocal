import { test, expect } from "@playwright/test";
const password = "clave-maestra-ficticia-de-prueba";

test("una bóveda existente se sigue abriendo igual tras la migración al índice", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async (password) => {
    const { randomBytes, deriveKey, encryptVault } = await import("/core/vault.mjs");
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

const passwordA = "mesa-cobre-nube-tiza-471";
const passwordB = "faro-limon-trigo-pizarra-902";

async function createFirst(page, name, pass, site) {
  await page.goto("/");
  await page.locator("#authUsername").fill(name);
  await page.locator("#masterPassword").fill(pass);
  await page.locator("#confirmPassword").fill(pass);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultGreeting")).toHaveText(`Hola, ${name}`);
  await addEntry(page, site);
}
async function addEntry(page, site) {
  await page.locator("#newEntryButton").click();
  await page.locator("#entrySite").fill(site);
  await page.locator("#entryPassword").fill("secreto-ficticio");
  await page.locator("#saveEntryButton").click();
  await expect(page.locator("#entryDialog")).not.toBeVisible();
}

test("crear un segundo usuario, volver a la pantalla y elegir cada uno muestra sus propios datos", async ({ page }) => {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.locator("#lockButton").click();
  await expect(page.locator("#profilePicker")).toBeHidden();
  await expect(page.locator("#authTitle")).toHaveText("Hola, Josua");
  await expect(page.locator("#cancelAddProfile")).toBeHidden();
  await page.locator("#addProfileButton").click();
  await expect(page.locator("#authUsernameGroup")).toBeVisible();
  await expect(page.locator("#confirmGroup")).toBeVisible();
  await expect(page.locator("#cancelAddProfile")).toBeVisible();
  await page.locator("#authUsername").fill("Ana");
  await page.locator("#masterPassword").fill(passwordB);
  await page.locator("#confirmPassword").fill(passwordB);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultGreeting")).toHaveText("Hola, Ana");
  await addEntry(page, "Correo B");
  await page.locator("#lockButton").click();

  await expect(page.locator("#profilePicker")).toBeVisible();
  const choices = page.locator("#profilePicker button.profile-choice");
  await expect(choices).toHaveCount(2);
  await expect(choices.filter({ hasText: "Ana" })).toHaveAttribute("aria-pressed", "true");
  await expect(choices.filter({ hasText: "Josua" })).toHaveAttribute("aria-pressed", "false");

  await choices.filter({ hasText: "Josua" }).click();
  await expect(page.locator("#authTitle")).toHaveText("Hola, Josua");
  await page.locator("#masterPassword").fill(passwordA);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#entryList")).toContainText("Correo A");
  await expect(page.locator("#entryList")).not.toContainText("Correo B");
  await page.locator("#lockButton").click();

  await page.locator("#profilePicker button.profile-choice", { hasText: "Ana" }).click();
  await expect(page.locator("#authTitle")).toHaveText("Hola, Ana");
  await page.locator("#masterPassword").fill(passwordA);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#authError")).not.toBeEmpty();
  await expect(page.locator("#vaultView")).toBeHidden();
  await page.locator("#masterPassword").fill(passwordB);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#entryList")).toContainText("Correo B");
  await expect(page.locator("#entryList")).not.toContainText("Correo A");
});

test("con un solo usuario el selector está oculto y el saludo es el de siempre", async ({ page }) => {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.locator("#lockButton").click();
  await expect(page.locator("#profilePicker")).toBeHidden();
  await expect(page.locator("#authTitle")).toHaveText("Hola, Josua");
  await expect(page.locator("#authUsernameGroup")).toBeHidden();
});

test("añadir un usuario con un nombre repetido muestra el error y no crea nada", async ({ page }) => {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.locator("#lockButton").click();
  await page.locator("#addProfileButton").click();
  await page.locator("#authUsername").fill("josua");
  await page.locator("#masterPassword").fill(passwordB);
  await page.locator("#confirmPassword").fill(passwordB);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#authError")).toHaveText("Ya existe un usuario con ese nombre.");
  const index = await page.evaluate(() => JSON.parse(localStorage.getItem("clavelocal.profiles.v1")));
  expect(index.profiles).toEqual([{ id: "main", name: "Josua" }]);
});

test("cancelar el alta vuelve al usuario anterior", async ({ page }) => {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.locator("#lockButton").click();
  await page.locator("#addProfileButton").click();
  await page.locator("#cancelAddProfile").click();
  await expect(page.locator("#authUsernameGroup")).toBeHidden();
  await expect(page.locator("#authTitle")).toHaveText("Hola, Josua");
  await expect(page.locator("#cancelAddProfile")).toBeHidden();
});

test("si falla el guardado del nuevo usuario no queda un perfil vacío ni se tocan los demás", async ({ page }) => {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.locator("#lockButton").click();
  const before = await page.evaluate(() => localStorage.getItem("clavelocal.vault.v1"));
  await page.locator("#addProfileButton").click();
  await page.locator("#authUsername").fill("Ana");
  await page.locator("#masterPassword").fill(passwordB);
  await page.locator("#confirmPassword").fill(passwordB);
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (/^clavelocal\.vault\.v1\.[0-9a-f]{8}/.test(key)) throw new DOMException("lleno", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await page.locator("#authSubmit").click();
  await expect(page.locator("#authError")).not.toBeEmpty();
  const index = await page.evaluate(() => JSON.parse(localStorage.getItem("clavelocal.profiles.v1")));
  expect(index.profiles).toEqual([{ id: "main", name: "Josua" }]);
  expect(await page.evaluate(() => localStorage.getItem("clavelocal.vault.v1"))).toBe(before);
  await expect(page.locator("#vaultView")).toBeHidden();
});

test("con 10 usuarios no se puede añadir otro", async ({ page }) => {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.evaluate(() => {
    const index = JSON.parse(localStorage.getItem("clavelocal.profiles.v1"));
    for (let i = 1; i < 10; i++) {
      const id = i.toString(16).padStart(8, "0");
      index.profiles.push({ id, name: `Usuario ${i}` });
      localStorage.setItem(`clavelocal.vault.v1.${id}`, "{}");
    }
    localStorage.setItem("clavelocal.profiles.v1", JSON.stringify(index));
  });
  await page.reload();
  await expect(page.locator("#profilePicker button.profile-choice")).toHaveCount(10);
  await expect(page.locator("#addProfileButton")).toBeDisabled();
});

test("elegir un usuario con la bóveda ilegible muestra su nombre, no el anterior, y no deja entrar", async ({ page }) => {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.evaluate(() => {
    const index = JSON.parse(localStorage.getItem("clavelocal.profiles.v1"));
    index.profiles.push({ id: "0000000a", name: "Ana" });
    localStorage.setItem("clavelocal.profiles.v1", JSON.stringify(index));
    localStorage.setItem("clavelocal.vault.v1.0000000a", "{}");
  });
  await page.locator("#lockButton").click();
  await expect(page.locator("#profilePicker button.profile-choice")).toHaveCount(2);
  await page.locator("#profilePicker button.profile-choice", { hasText: "Ana" }).click();
  await expect(page.locator("#authTitle")).toHaveText("Hola, Ana");
  await expect(page.locator("#profileAvatar")).toHaveText("AN");
  await expect(page.locator("#authError")).not.toBeEmpty();
  await expect(page.locator("#authSubmit")).toBeDisabled();
  await expect(page.locator("#addProfileButton")).toBeHidden();
  await expect(page.locator("#authUsernameGroup")).toBeHidden();
  await page.locator("#profilePicker button.profile-choice", { hasText: "Josua" }).click();
  await expect(page.locator("#authTitle")).toHaveText("Hola, Josua");
  await expect(page.locator("#authError")).toBeEmpty();
});

test("cambiar de usuario o cancelar el alta borra los campos y el error", async ({ page }) => {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.locator("#lockButton").click();
  await page.locator("#addProfileButton").click();
  await page.locator("#authUsername").fill("Ana");
  await page.locator("#masterPassword").fill(passwordB);
  await page.locator("#confirmPassword").fill("otra-distinta-cualquiera-5");
  await page.locator("#authSubmit").click();
  await expect(page.locator("#authError")).not.toBeEmpty();
  await page.locator("#cancelAddProfile").click();
  await expect(page.locator("#authError")).toBeEmpty();
  await expect(page.locator("#masterPassword")).toHaveValue("");
  await page.locator("#addProfileButton").click();
  await expect(page.locator("#authUsername")).toHaveValue("");
  await expect(page.locator("#masterPassword")).toHaveValue("");
  await page.locator("#authUsername").fill("Ana");
  await page.locator("#masterPassword").fill(passwordB);
  await page.locator("#confirmPassword").fill(passwordB);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultGreeting")).toHaveText("Hola, Ana");
  await page.locator("#lockButton").click();
  await page.locator("#masterPassword").fill("equivocada-123456");
  await page.locator("#authSubmit").click();
  await expect(page.locator("#authError")).not.toBeEmpty();
  await page.locator("#profilePicker button.profile-choice", { hasText: "Josua" }).click();
  await expect(page.locator("#authError")).toBeEmpty();
  await expect(page.locator("#masterPassword")).toHaveValue("");
});

test("tras un fallo al crear, el modo añadir sigue y un segundo intento funciona", async ({ page }) => {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.locator("#lockButton").click();
  await page.locator("#addProfileButton").click();
  await page.locator("#authUsername").fill("Ana");
  await page.locator("#masterPassword").fill(passwordB);
  await page.locator("#confirmPassword").fill(passwordB);
  await page.evaluate(() => {
    window.__failWrites = true;
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (window.__failWrites && /^clavelocal\.vault\.v1\.[0-9a-f]{8}/.test(key)) throw new DOMException("lleno", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await page.locator("#authSubmit").click();
  await expect(page.locator("#authError")).not.toBeEmpty();
  await expect(page.locator("#authTitle")).toHaveText("Añade un usuario");
  await expect(page.locator("#cancelAddProfile")).toBeVisible();
  await page.evaluate(() => { window.__failWrites = false; });
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultGreeting")).toHaveText("Hola, Ana");
  const index = await page.evaluate(() => JSON.parse(localStorage.getItem("clavelocal.profiles.v1")));
  expect(index.profiles.map((p) => p.name)).toEqual(["Josua", "Ana"]);
});

test("un fallo del almacenamiento al añadir se explica en español", async ({ page }) => {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.locator("#lockButton").click();
  await page.locator("#addProfileButton").click();
  await page.locator("#authUsername").fill("Ana");
  await page.locator("#masterPassword").fill(passwordB);
  await page.locator("#confirmPassword").fill(passwordB);
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "clavelocal.profiles.v1") throw new DOMException("quota exceeded raw", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await page.locator("#authSubmit").click();
  await expect(page.locator("#authError")).toHaveText("No se pudo guardar el usuario. Revisa el espacio disponible del navegador.");
});

test("con 10 usuarios el motivo se ve como texto", async ({ page }) => {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.evaluate(() => {
    const index = JSON.parse(localStorage.getItem("clavelocal.profiles.v1"));
    for (let i = 1; i < 10; i++) {
      const id = i.toString(16).padStart(8, "0");
      index.profiles.push({ id, name: `Usuario ${i}` });
      localStorage.setItem(`clavelocal.vault.v1.${id}`, "{}");
    }
    localStorage.setItem("clavelocal.profiles.v1", JSON.stringify(index));
  });
  await page.reload();
  await expect(page.locator("#profileLimitNote")).toHaveText("Puedes tener hasta 10 usuarios.");
});

async function twoProfiles(page) {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.locator("#lockButton").click();
  await page.locator("#addProfileButton").click();
  await page.locator("#authUsername").fill("Ana");
  await page.locator("#masterPassword").fill(passwordB);
  await page.locator("#confirmPassword").fill(passwordB);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultGreeting")).toHaveText("Hola, Ana");
  await addEntry(page, "Correo B");
  await page.locator("#lockButton").click();
  await page.locator("#profilePicker button.profile-choice", { hasText: "Josua" }).click();
  await page.locator("#masterPassword").fill(passwordA);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#entryList")).toContainText("Correo A");
}

test("cambiar de usuario bloquea, limpia la sesión y muestra el selector", async ({ page }) => {
  await twoProfiles(page);
  await page.locator("#searchInput").fill("Correo");
  await page.locator("#newEntryButton").click();
  await page.locator("#entrySite").fill("Pendiente sin guardar");
  await page.locator("#entryDialog").evaluate((dialog) => dialog.close());
  await expect(page.locator("#switchUserButton")).toBeEnabled();
  await page.locator("#sidebarFooter").evaluate((el) => el.classList.add("open"));
  await page.locator("#switchUserButton").click();
  await expect(page.locator("#welcomeView")).toBeVisible();
  await expect(page.locator("#vaultView")).toBeHidden();
  await expect(page.locator("#profilePicker")).toBeVisible();
  await expect(page.locator("#entryList .entry-card, #entryList > *")).toHaveCount(0);
  await expect(page.locator("#masterPassword")).toHaveValue("");
  await expect(page.locator("#searchInput")).toHaveValue("");
  await expect(page.locator("#entrySite")).toHaveValue("");
  expect(await page.locator("dialog[open]").count()).toBe(0);
  expect(await page.evaluate(() => document.body.innerText.includes("Correo A"))).toBe(false);
});

test("cambiar de usuario con un guardado en curso no mezcla ni toca la bóveda del otro", async ({ page }) => {
  await twoProfiles(page);
  const anaBefore = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith("clavelocal.vault") && k !== "clavelocal.vault.v1").map((k) => [k, localStorage.getItem(k)])));
  expect(Object.keys(anaBefore).length).toBeGreaterThan(0);
  await page.locator("#newEntryButton").click();
  await page.locator("#entrySite").fill("Carrera");
  await page.locator("#entryPassword").fill("secreto-ficticio");
  await page.evaluate(() => {
    document.querySelector("#saveEntryButton").click();
    document.querySelector("#switchUserButton").click();
  });
  await expect(page.locator("#welcomeView")).toBeVisible();
  await page.waitForTimeout(500);
  const anaAfter = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith("clavelocal.vault") && k !== "clavelocal.vault.v1").map((k) => [k, localStorage.getItem(k)])));
  expect(anaAfter).toEqual(anaBefore);
  await expect(page.locator("#vaultView")).toBeHidden();
  await expect(page.locator("#masterPassword")).toHaveValue("");
  await page.locator("#masterPassword").fill(passwordA);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#entryList")).toContainText("Correo A");
  await expect(page.locator("#entryList")).not.toContainText("Correo B");
  const count = await page.locator("#entryList", { hasText: "Carrera" }).count();
  expect([0, 1]).toContain(count);
  await page.locator("#switchUserButton").click();
  await page.locator("#profilePicker button.profile-choice", { hasText: "Ana" }).click();
  await page.locator("#masterPassword").fill(passwordB);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#entryList")).toContainText("Correo B");
  await expect(page.locator("#entryList")).not.toContainText("Correo A");
  await expect(page.locator("#entryList")).not.toContainText("Carrera");
});

test("en la demostración el botón de cambiar de usuario está deshabilitado", async ({ page }) => {
  await page.goto("/");
  await page.locator("html[data-ready]").waitFor({ state: "attached" });

  await page.locator("#demoButton").click();
  await expect(page.locator("#vaultView")).toBeVisible();
  await expect(page.locator("#switchUserButton")).toBeDisabled();
});

const snapshot = (page, predicate) => page.evaluate((src) => {
  const keep = new Function("k", `return ${src}`);
  return Object.fromEntries(Object.keys(localStorage).filter((k) => keep(k)).map((k) => [k, localStorage.getItem(k)]));
}, predicate);

test("renombrar desde Mi perfil actualiza el selector", async ({ page }) => {
  await twoProfiles(page);
  await page.locator("#sidebarFooter").evaluate((el) => el.classList.add("open"));
  await page.locator("#profileButton").click();
  await page.locator("#profileUsername").fill("José Luis");
  await page.locator("#saveProfile").click();
  await expect(page.locator("#vaultGreeting")).toHaveText("Hola, José Luis");
  await page.locator("#lockButton").click();
  await expect(page.locator("#profilePicker button.profile-choice", { hasText: "José Luis" })).toBeVisible();
  const index = await page.evaluate(() => JSON.parse(localStorage.getItem("clavelocal.profiles.v1")));
  expect(index.profiles.map((p) => p.name)).toEqual(["José Luis", "Ana"]);
});

test("renombrar a un nombre que ya usa otro usuario se rechaza", async ({ page }) => {
  await twoProfiles(page);
  await page.locator("#sidebarFooter").evaluate((el) => el.classList.add("open"));
  await page.locator("#profileButton").click();
  await page.locator("#profileUsername").fill("ana");
  await page.locator("#saveProfile").click();
  await expect(page.locator("#profileError")).toHaveText("Ya existe un usuario con ese nombre.");
  await expect(page.locator("#vaultGreeting")).toHaveText("Hola, Josua");
});

test("eliminar un usuario sin desbloquearlo exige escribir su nombre y no toca al otro", async ({ page }) => {
  await twoProfiles(page);
  await page.locator("#lockButton").click();
  const josuaBefore = await snapshot(page, `!/\\.[0-9a-f]{8}(\\.|$)/.test(k) && k !== "clavelocal.profiles.v1"`);
  expect(Object.keys(josuaBefore).length).toBeGreaterThan(0);
  await page.locator("#profilePicker button.profile-choice", { hasText: "Ana" }).click();
  await page.locator("#deleteProfileButton").click();
  await expect(page.locator("#deleteProfileDialog")).toBeVisible();
  await expect(page.locator("#deleteProfileConfirm")).toBeDisabled();
  await page.locator("#deleteProfileConfirmName").fill("Anna");
  await expect(page.locator("#deleteProfileConfirm")).toBeDisabled();
  await page.locator("#deleteProfileConfirmName").fill("ana");
  await expect(page.locator("#deleteProfileConfirm")).toBeDisabled();
  await page.locator("#deleteProfileConfirmName").fill("Ana");
  await expect(page.locator("#deleteProfileConfirm")).toBeEnabled();
  await page.locator("#deleteProfileConfirm").click();
  await expect(page.locator("#deleteProfileDialog")).not.toBeVisible();
  await expect(page.locator("#profilePicker")).toBeHidden();
  await expect(page.locator("#authTitle")).toHaveText("Hola, Josua");
  expect(await snapshot(page, `!/\\.[0-9a-f]{8}(\\.|$)/.test(k) && k !== "clavelocal.profiles.v1"`)).toEqual(josuaBefore);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /\.[0-9a-f]{8}(\.|$)/.test(k)))).toEqual([]);
  const index = await page.evaluate(() => JSON.parse(localStorage.getItem("clavelocal.profiles.v1")));
  expect(index.profiles).toEqual([{ id: "main", name: "Josua" }]);
  await page.locator("#masterPassword").fill(passwordA);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#entryList")).toContainText("Correo A");
});

test("el diálogo de eliminar borra el campo al cerrarse y el mensaje avisa con la bóveda cerrada", async ({ page }) => {
  await twoProfiles(page);
  await page.locator("#lockButton").click();
  await page.locator("#deleteProfileButton").click();
  await expect(page.locator("#deleteProfileMessage")).not.toContainText("exporta");
  await page.locator("#deleteProfileConfirmName").fill("Josua");
  await page.locator("#deleteProfileCancel").click();
  await expect(page.locator("#deleteProfileDialog")).not.toBeVisible();
  await page.locator("#deleteProfileButton").click();
  await expect(page.locator("#deleteProfileConfirmName")).toHaveValue("");
  await expect(page.locator("#deleteProfileConfirm")).toBeDisabled();
});

test("eliminar el último usuario vuelve a Crea tu perfil", async ({ page }) => {
  await createFirst(page, "Josua", passwordA, "Correo A");
  await page.locator("#lockButton").click();
  await page.locator("#deleteProfileButton").click();
  await page.locator("#deleteProfileConfirmName").fill("Josua");
  await page.locator("#deleteProfileConfirm").click();
  await expect(page.locator("#authTitle")).toHaveText("Crea tu perfil");
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("clavelocal.vault") || k === "clavelocal.profile.v1"))).toEqual([]);
  const index = await page.evaluate(() => JSON.parse(localStorage.getItem("clavelocal.profiles.v1")));
  expect(index.profiles).toEqual([]);
});

test("eliminar el usuario abierto desde Mi perfil recomienda exportar y bloquea la bóveda", async ({ page }) => {
  await twoProfiles(page);
  const anaBefore = await snapshot(page, `/\\.[0-9a-f]{8}(\\.|$)/.test(k)`);
  await page.locator("#sidebarFooter").evaluate((el) => el.classList.add("open"));
  await page.locator("#profileButton").click();
  await page.locator("#profileDeleteButton").click();
  await expect(page.locator("#deleteProfileMessage")).toContainText("exporta");
  await expect(page.locator("#profileDialog")).not.toBeVisible();
  await page.locator("#deleteProfileConfirmName").fill("Josua");
  await page.locator("#deleteProfileConfirm").click();
  await expect(page.locator("#vaultView")).toBeHidden();
  await expect(page.locator("#welcomeView")).toBeVisible();
  await expect(page.locator("#authTitle")).toHaveText("Hola, Ana");
  expect(await page.evaluate(() => document.body.innerText.includes("Correo A"))).toBe(false);
  expect(await page.evaluate(() => ["clavelocal.vault.v1", "clavelocal.profile.v1"].map((k) => localStorage.getItem(k)))).toEqual([null, null]);
  expect(await snapshot(page, `/\\.[0-9a-f]{8}(\\.|$)/.test(k)`)).toEqual(anaBefore);
});

test("eliminar en una pestaña no deja a otra con un usuario borrado en Crea tu perfil", async ({ page, context }) => {
  await twoProfiles(page);
  await page.locator("#lockButton").click();
  const other = await context.newPage();
  await other.goto("/");
  await other.locator("#profilePicker button.profile-choice", { hasText: "Ana" }).click();
  await expect(other.locator("#authTitle")).toHaveText("Hola, Ana");
  await page.locator("#profilePicker button.profile-choice", { hasText: "Ana" }).click();
  await page.locator("#deleteProfileButton").click();
  await page.locator("#deleteProfileConfirmName").fill("Ana");
  await page.locator("#deleteProfileConfirm").click();
  await expect(page.locator("#authTitle")).toHaveText("Hola, Josua");
  await expect(other.locator("#authTitle")).toHaveText("Hola, Josua");
  await other.locator("#masterPassword").fill(passwordA);
  await other.locator("#authSubmit").click();
  await expect(other.locator("#entryList")).toContainText("Correo A");
  expect(await other.evaluate(() => Object.keys(localStorage).filter((k) => /\.[0-9a-f]{8}(\.|$)/.test(k)))).toEqual([]);
});

async function otherVaultKey(page) {
  return page.evaluate(() => Object.keys(localStorage).find((k) => /^clavelocal\.vault\.v1\.[0-9a-f]{8}$/.test(k)));
}
async function makeBackup(page, username, pass) {
  return page.evaluate(async ({ username, pass }) => {
    const { randomBytes, deriveKey, encryptVault } = await import("/core/vault.mjs");
    const salt = randomBytes(16);
    const vault = { version: 1, profile: { version: 1, username }, entries: [{ id: "r-1", site: "Restaurado", username: "x@example.invalid", password: "ficticia", notes: "", category: "Personal", favorite: false, updatedAt: "2026-11-09T00:00:00Z" }] };
    return JSON.stringify(await encryptVault(await deriveKey(pass, salt), vault, salt));
  }, { username, pass });
}
async function restoreFromLock(page, backup, pass) {
  await page.locator("#helpButton").click();
  const chooser = page.waitForEvent("filechooser");
  await page.locator("#restoreButton").click();
  await (await chooser).setFiles({ name: "copia.json", mimeType: "application/json", buffer: Buffer.from(backup) });
  await page.locator("#importPassword").fill(pass);
  await page.locator("#importForm button[type=submit]").click();
  await page.locator("#confirmOk").click();
}

test("restaurar una copia reemplaza solo la bóveda del usuario abierto y sincroniza su nombre en el índice", async ({ page }) => {
  await twoProfiles(page);
  await page.locator("#lockButton").click();
  const otherKey = await otherVaultKey(page);
  const otherBefore = await page.evaluate((k) => localStorage.getItem(k), otherKey);
  const backup = await makeBackup(page, "Renombrado", passwordA);
  await page.locator("#profilePicker button.profile-choice", { hasText: "Josua" }).click();
  await restoreFromLock(page, backup, passwordA);
  await expect(page.locator("#authTitle")).toHaveText("Hola, Renombrado");
  await expect(page.locator("#profilePicker button.profile-choice", { hasText: "Renombrado" })).toHaveCount(1);
  await expect(page.locator("#profilePicker button.profile-choice", { hasText: "Ana" })).toHaveCount(1);
  expect(await page.evaluate((k) => localStorage.getItem(k), otherKey)).toBe(otherBefore);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("clavelocal.profile.v1")).username)).toBe("Renombrado");
  await page.locator("#masterPassword").fill(passwordA);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#entryList")).toContainText("Restaurado");
  await expect(page.locator("#entryList")).not.toContainText("Correo A");
});

test("restaurar una copia cuyo nombre ya usa otro usuario conserva el nombre del índice y avisa", async ({ page }) => {
  await twoProfiles(page);
  await page.locator("#lockButton").click();
  const backup = await makeBackup(page, "Ana", passwordA);
  await page.locator("#profilePicker button.profile-choice", { hasText: "Josua" }).click();
  await restoreFromLock(page, backup, passwordA);
  await expect(page.locator("#toast")).toContainText("ya lo usa otro usuario");
  await expect(page.locator("#profilePicker button.profile-choice", { hasText: "Josua" })).toHaveCount(1);
  await expect(page.locator("#profilePicker button.profile-choice", { hasText: "Ana" })).toHaveCount(1);
  await expect(page.locator("#authTitle")).toHaveText("Hola, Josua");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("clavelocal.profile.v1")).username)).toBe("Josua");
});

test("restaurar con el segundo usuario activo solo cambia su bóveda y sincroniza su nombre", async ({ page }) => {
  await twoProfiles(page);
  await page.locator("#lockButton").click();
  const mainBefore = await page.evaluate(() => localStorage.getItem("clavelocal.vault.v1"));
  const cacheBefore = await page.evaluate(() => localStorage.getItem("clavelocal.profile.v1"));
  const otherKey = await otherVaultKey(page);
  const otherBefore = await page.evaluate((k) => localStorage.getItem(k), otherKey);
  const backup = await makeBackup(page, "Beatriz", passwordB);
  await page.locator("#profilePicker button.profile-choice", { hasText: "Ana" }).click();
  await restoreFromLock(page, backup, passwordB);
  await expect(page.locator("#authTitle")).toHaveText("Hola, Beatriz");
  await expect(page.locator("#profilePicker button.profile-choice", { hasText: "Josua" })).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem("clavelocal.vault.v1"))).toBe(mainBefore);
  expect(await page.evaluate(() => localStorage.getItem("clavelocal.profile.v1"))).toBe(cacheBefore);
  expect(await page.evaluate((k) => localStorage.getItem(k), otherKey)).not.toBe(otherBefore);
  await page.locator("#masterPassword").fill(passwordB);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#entryList")).toContainText("Restaurado");
});

test("restaurar una copia sin perfil no rompe el índice", async ({ page }) => {
  await twoProfiles(page);
  await page.locator("#lockButton").click();
  const backup = await page.evaluate(async (pass) => {
    const { randomBytes, deriveKey, encryptVault } = await import("/core/vault.mjs");
    const salt = randomBytes(16);
    return JSON.stringify(await encryptVault(await deriveKey(pass, salt), { version: 1, entries: [] }, salt));
  }, passwordA);
  await page.locator("#profilePicker button.profile-choice", { hasText: "Josua" }).click();
  await restoreFromLock(page, backup, passwordA);
  await expect(page.locator("#authTitle")).toHaveText("Hola, Josua");
  await expect(page.locator("#profilePicker button.profile-choice")).toHaveCount(2);
});

test("exportar y «copia anterior» usan la bóveda del usuario activo", async ({ page }) => {
  await twoProfiles(page);
  const otherKey = await otherVaultKey(page);
  const mainRaw = await page.evaluate(() => localStorage.getItem("clavelocal.vault.v1"));
  await addEntry(page, "Segundo cambio");
  const readDownload = async (trigger) => {
    const download = page.waitForEvent("download");
    await trigger();
    const stream = await (await download).createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks).toString());
  };
  const exported = await readDownload(() => page.locator("#exportButton").click());
  expect(exported).toEqual(JSON.parse(await page.evaluate(() => localStorage.getItem("clavelocal.vault.v1"))));
  expect(exported).not.toEqual(JSON.parse(await page.evaluate((k) => localStorage.getItem(k), otherKey)));
  await page.locator("#lockButton").click();
  await page.locator("#helpButton").click();
  const previous = await readDownload(() => page.locator("#previousBackupButton").click());
  expect(previous).toEqual(JSON.parse(await page.evaluate(() => localStorage.getItem("clavelocal.vault.v1.previous"))));
  expect(previous).toEqual(JSON.parse(mainRaw));
  expect(previous).not.toEqual(exported);
});

test("un cambio en la bóveda de otro usuario desde otra pestaña no bloquea la sesión activa", async ({ page, context }) => {
  await twoProfiles(page);
  const otherKey = await otherVaultKey(page);
  const second = await context.newPage();
  await second.goto("/");
  await second.evaluate((k) => localStorage.setItem(k, localStorage.getItem(k) + " "), otherKey);
  await page.waitForTimeout(500);
  await expect(page.locator("#vaultView")).toBeVisible();
  await expect(page.locator("#entryList")).toContainText("Correo A");
});

test("índice dañado en localStorage: la app arranca y ambos usuarios aparecen hasta desbloquear", async ({ page }) => {
  await twoProfiles(page);
  await page.locator("#lockButton").click();
  const otherKey = await otherVaultKey(page);
  await page.evaluate(() => localStorage.setItem("clavelocal.profiles.v1", "{no es json"));
  await page.reload();
  const choices = page.locator("#profilePicker button.profile-choice");
  await expect(choices).toHaveCount(2);
  await expect(choices.filter({ hasText: "Josua" })).toHaveCount(1);
  await expect(choices.filter({ hasText: /Perfil \d/ })).toHaveCount(1);
  await choices.filter({ hasText: /Perfil \d/ }).click();
  await page.locator("#masterPassword").fill(passwordB);
  await page.locator("#authSubmit").click();
  await expect(page.locator("#vaultGreeting")).toHaveText("Hola, Ana");
  await page.locator("#lockButton").click();
  await expect(page.locator("#profilePicker button.profile-choice", { hasText: "Ana" })).toHaveCount(1);
  expect(otherKey).toBeTruthy();
});
