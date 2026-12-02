import assert from "node:assert/strict";
import test from "node:test";
import { appModules, read } from "./app-modules.mjs";

test("los archivos JavaScript evitan patrones de ejecución dinámica", async () => {
  const modules = await appModules();
  modules.set("server.mjs", await read("server.mjs"));
  for (const [path, source] of modules) {
    for (const pattern of [/\beval\s*\(/, /new\s+Function\b/, /\.innerHTML\s*=/, /document\.write\s*\(/]) {
      assert.doesNotMatch(source, pattern, `Patrón inseguro en ${path}: ${pattern}`);
    }
  }
});

test("la aplicación declara una CSP estricta para alojamiento estático", async () => {
  const html = await read("src/index.html");
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /script-src 'self'/);
  assert.doesNotMatch(html, /unsafe-inline|unsafe-eval/);
});

test("el servidor limita red, rutas y tipos de contenido", async () => {
  const source = await read("server.mjs");
  assert.match(source, /connect-src 'none'/);
  assert.match(source, /X-Content-Type-Options/);
  assert.match(source, /Referrer-Policy/);
  assert.match(source, /Permissions-Policy/);
  assert.match(source, /const allowed = new Set/);
  assert.match(source, /if \(!allowed\.has\(pathname\)\)/);
});

test("cada nombre importado existe en el módulo de la app que lo exporta", async () => {
  const modules = await appModules();
  const { posix } = await import("node:path");
  // Exported names per module, read once; imports are then checked by set membership (no regex built from data).
  const exportsOf = new Map([...modules].map(([path, source]) => [
    path,
    new Set([...source.matchAll(/^export (?:async )?(?:function|const|let|class) ([\w$]+)/gm)].map(([, name]) => name)),
  ]));
  const missing = [];
  for (const [path, source] of modules) {
    for (const [, names, relative] of source.matchAll(/^import \{([^}]*)\} from "(\.\.?\/[^"]+\.mjs)";/gm)) {
      const target = posix.join(posix.dirname(path), relative);
      const exported = exportsOf.get(target) ?? new Set();
      for (const name of names.split(",").map((part) => part.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
        if (!exported.has(name)) missing.push(`${path}: ${name} no se exporta en ${target}`);
      }
    }
  }
  assert.deepEqual(missing, [], missing.join("\n"));
});
