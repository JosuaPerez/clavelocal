# Alcance para una auditoría externa

Este documento resume lo que una persona o empresa auditora necesita para revisar ClaveLocal. Se mantiene junto al código; si algo no coincide con el repositorio, manda el repositorio.

## Qué es ClaveLocal

Gestor y generador de contraseñas **local**: sin cuentas, sin servidor y sin sincronización. La bóveda se cifra en el WebView con Web Crypto y se guarda en `localStorage` del perfil de WebView2 (app de escritorio Tauri 2 para Windows) o del navegador (modo avanzado con un servidor local Node). Proyecto educativo y comunitario, mantenido por una persona. Licencia MIT.

## Lo que más interesa revisar (por prioridad)

Las rutas son relativas a `src/`: la lógica está en `core/` y la interfaz en `ui/`.

1. **Formato de bóveda y cifrado** — `core/vault.mjs`, `core/session.mjs`.
   - `clavelocal-v1`: AES-256-GCM con clave derivada por PBKDF2-SHA256 (600.000 iteraciones; se migra desde 310.000).
   - `clavelocal-v2` (0.8.0): una clave de datos aleatoria cifra la bóveda y queda envuelta por la clave maestra (PBKDF2) y, opcionalmente, por una clave de recuperación (HKDF). Diseño en el [ADR 0003](../adr/0003-perfiles-y-clave-de-recuperacion.md); decisiones de implementación en su sección «Decisiones de implementación (entrega 2)».
   - Preguntas concretas: validación estricta del sobre antes de derivar; separación de AAD por tipo de envoltura; ausencia de compromiso de clave en GCM (ver la auditoría interna); manejo de los bytes de la clave de datos; rotación al usar o regenerar la recuperación.
2. **Clave de recuperación** — `core/recovery-key.mjs`, `ui/recovery.mjs`, `ui/forgot.mjs`. 160 bits en base32 de Crockford con carácter de verificación; nunca se guarda; activar, regenerar y desactivar piden la clave maestra; «Olvidé mi clave» obliga a fijar una clave nueva y rota la clave de datos.
3. **Escrituras y concurrencia** — `VaultStore` en `core/vault.mjs` (compare-and-swap, copia `.previous`), Web Locks y eventos `storage` entre pestañas (`ui/context.mjs`, `ui/session.mjs`, `app.js`).
4. **Datos externos** — restauración de copias (`ui/import.mjs`), CSV (`core/csv.mjs`) y JSON de Bitwarden (`core/importers.mjs`). Hay *fuzzing* con semilla en `test/fuzz.test.mjs`.
5. **Parte nativa y actualizador** — `src-tauri/src/main.rs` (tres comandos IPC: `check_update`, `install_update`, `copy_secret`), `src-tauri/src/clipboard.rs` (Win32 con `unsafe`), `tauri.conf.json` (CSP, `capabilities: []`, actualizador con `requireSignedVersion` y sin *downgrades*). Proceso de firma en [UPDATES.md](../UPDATES.md).
6. **Modo navegador local** — `server.mjs` en la raíz del repositorio (puerto fijo, comprobación de `Host`, lista cerrada de rutas dentro de `src/`).

## Fuera de alcance

- Dependencias de terceros más allá de su uso (Tauri, plugin de actualización y WebView2 se tratan como confiables). GLib vendorizado tiene su propio seguimiento en [`security/GLIB_BACKPORT.md`](../../security/GLIB_BACKPORT.md).
- Malware con acceso a la sesión de Windows, administradores del equipo y ataques físicos con el equipo desbloqueado (ver [THREAT_MODEL.md](../THREAT_MODEL.md)).
- La demo pública (`web/`, `site/`): solo datos ficticios.
- Firma Authenticode: todavía no existe.

## Documentación de partida

- [THREAT_MODEL.md](../THREAT_MODEL.md): activos, límites, cada mecanismo y sus riesgos conocidos.
- ADR [0001](../adr/0001-almacenamiento-nativo.md) (almacenamiento), [0002](../adr/0002-argon2id-y-archivo-de-clave.md) (Argon2id, no implementado) y [0003](../adr/0003-perfiles-y-clave-de-recuperacion.md) (perfiles y recuperación).
- [AUDITORIA-INTERNA-2026-12.md](AUDITORIA-INTERNA-2026-12.md): lo que ya se revisó, lo corregido y lo que quedó sin revisar.
- [LOCAL_PROFILE.md](../LOCAL_PROFILE.md) y [PRIVACY.md](../PRIVACY.md).

## Cómo compilar y probar

Requisitos: Node.js 20 o posterior; para la app de escritorio, Rust estable y las herramientas de Tauri 2 en Windows.

```powershell
npm ci
npm test                 # pruebas unitarias, incluido el fuzzing con semilla fija
npm run build
npx playwright install chromium
npm run test:e2e         # pruebas de extremo a extremo en Chromium
npm run desktop:build    # instalador NSIS (Windows)
```

Los vectores de compatibilidad `v1` están en `test/vectors/` y las funciones de guardado de 0.3.2 en `test/compat/`. Las pruebas del formato `v2` están en `test/vault-v2.test.mjs` y `e2e/vault-v2.spec.mjs`; los flujos de recuperación, en `e2e/recovery.spec.mjs`.

## Contacto y divulgación

Según [SECURITY.md](../../SECURITY.md). Los hallazgos se corrigen en PR públicos con pruebas, después de acordar la divulgación.
