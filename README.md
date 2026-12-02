# ClaveLocal 🔐

**Gestor y generador de contraseñas local, privado y de código abierto, en español.**

![Presentación de ClaveLocal](assets/clavelocal-launch.png)

ClaveLocal nace de una idea sencilla: una herramienta de contraseñas debería ser útil sin obligarte a crear una cuenta ni enviar tus datos a un servidor. La bóveda se cifra en tu equipo y no sale de él: no hay nube, cuentas, anuncios ni telemetría.

> [!IMPORTANT]
> ClaveLocal es un proyecto educativo y comunitario y **todavía no tiene una auditoría independiente**. Para secretos críticos, usa un gestor con auditorías públicas y trayectoria comprobada. Si quieres ayudar a cambiar eso, mira [cómo contribuir](#cómo-contribuir).

**Estado:** la versión publicada es **0.8.0** (Windows, experimental), con clave de recuperación opcional. La revisión de seguridad independiente de su formato está pendiente ([#73](https://github.com/JosuaPerez/clavelocal/issues/73)).

## ¿Qué buscas?

| Si quieres… | Empieza por |
| --- | --- |
| **Probarlo** sin instalar nada | La [demo pública](https://josuaperez.github.io/clavelocal/), con datos ficticios |
| **Usarlo** en Windows | [Instalar](#instalar-en-windows) |
| **Contribuir** con código, pruebas o documentación | [Cómo contribuir](#cómo-contribuir) y los issues [`good first issue`](https://github.com/JosuaPerez/clavelocal/issues?q=is%3Aopen+label%3A%22good+first+issue%22) |
| **Revisar la seguridad** | [Modelo de amenazas](docs/THREAT_MODEL.md) y [alcance para auditores](docs/security/ALCANCE-AUDITORIA.md) |

## Qué hace

- **Bóveda cifrada** con AES-256-GCM y clave derivada con PBKDF2-SHA-256 (600.000 iteraciones), todo con Web Crypto.
- **Varios usuarios** en el mismo equipo, cada uno con su bóveda y su clave maestra.
- **Generador** de contraseñas y de frases al estilo Diceware, con lista propia de 2.048 palabras en español.
- **Salud de la bóveda:** claves repetidas, cortas o predecibles y entradas sin editar desde hace tiempo, sin usar la red.
- **Búsqueda, categorías y favoritas.**
- **Portapapeles** que se limpia a los 30 segundos y **bloqueo automático** configurable.
- **Copias cifradas** para exportar y restaurar, y recordatorio si llevas tiempo sin exportar.
- **Importación** desde Bitwarden, KeePassXC, 1Password, Chrome y Brave ([guía](docs/IMPORTAR.md)).
- **Actualizaciones firmadas** en la app de escritorio, con confirmación antes de instalar.
- **Clave de recuperación** opcional para no perder la bóveda si olvidas la clave maestra.

## Instalar en Windows

1. Abre [las versiones publicadas](https://github.com/JosuaPerez/clavelocal/releases) y descarga el instalador `.exe`.
2. Instálalo para tu usuario y abre ClaveLocal. No necesitas Node.js ni Git.
3. Crea una clave maestra larga y única, y exporta una copia cifrada.

El instalador aún no tiene firma de editor (Authenticode), así que Windows puede mostrar una advertencia. **No desactives las protecciones del sistema para instalarlo.** Las actualizaciones sí se verifican con firma dentro de la app: ver [actualizaciones](docs/UPDATES.md) y [firma de Windows](docs/WINDOWS_SIGNING.md).

En Linux y macOS puedes usar el [modo navegador local](#ejecutar-desde-el-código-fuente).

## Cómo protege los datos

```text
Clave maestra ── PBKDF2-SHA-256 + salt ──► clave AES-256 ──► AES-256-GCM ──► bóveda cifrada (en este equipo)
```

La clave maestra no se guarda nunca. Las entradas solo están descifradas en memoria mientras la bóveda está abierta. El nombre de usuario se guarda como dato visible para mostrar la bienvenida, pero no sirve para descifrar nada ([perfil local](docs/LOCAL_PROFILE.md)).

Si activas la clave de recuperación (desde 0.8), la bóveda usa el formato `v2`: una clave de datos aleatoria cifra la bóveda y queda protegida por la clave maestra y por la de recuperación. El diseño está en el [ADR 0003](docs/adr/0003-perfiles-y-clave-de-recuperacion.md) y los riesgos en el [modelo de amenazas](docs/THREAT_MODEL.md#clave-de-recuperación).

## Cómo está organizado

```text
src/                 La app (HTML, CSS y JavaScript sin frameworks ni librerías remotas)
├── index.html       Estructura de todas las pantallas y diálogos
├── styles.css       Estilos (tema claro y oscuro)
├── app.js           Punto de entrada: conecta botones y eventos y abre el último usuario
├── core/            Lógica sin interfaz, con pruebas unitarias
│   ├── vault.mjs        Formato de bóveda, cifrado y guardado seguro (v1 y v2)
│   ├── session.mjs      Abrir, migrar y cambiar la clave maestra
│   ├── recovery-key.mjs Clave de recuperación
│   ├── profiles.mjs     Varios usuarios en el mismo equipo
│   ├── csv.mjs, importers.mjs   Importación desde otros gestores
│   └── …                Generador, salud, ajustes, fortaleza de claves…
└── ui/              Una pantalla o función por módulo
    ├── context.mjs      Estado compartido y guardado de la bóveda
    ├── auth.mjs         Pantalla de acceso
    ├── entries.mjs      Lista y editor de contraseñas
    └── …                Seguridad, recuperación, salud, importación, actualizador…
src-tauri/           App de escritorio para Windows (Tauri 2, Rust): portapapeles y actualizador
test/                Pruebas unitarias (node:test), incluido fuzzing con semilla
e2e/                 Pruebas de extremo a extremo (Playwright)
docs/                Documentación: modelo de amenazas, ADRs, guías, notas de versión
scripts/             Construcción, vista previa y preparación de actualizaciones firmadas
web/                 Página pública y canal de actualizaciones (GitHub Pages)
server.mjs           Servidor local del modo navegador (`npm start`)
```

## Ejecutar desde el código fuente

Requisitos: [Node.js](https://nodejs.org/) 20 o posterior.

```powershell
npm ci
npm start
```

La app se abre en `http://127.0.0.1:4173` y solo es accesible desde tu equipo. En Windows también puedes hacer doble clic en `Abrir ClaveLocal.bat`. Este modo usa un puerto fijo; lee sus [riesgos](docs/THREAT_MODEL.md#modo-navegador-local) antes de usarlo con datos reales.

## Cómo contribuir

Toda ayuda cuenta, también la primera contribución. Algunas ideas:

- **Probar los importadores** de KeePassXC y 1Password con exportaciones reales de datos ficticios ([#69](https://github.com/JosuaPerez/clavelocal/issues/69), [#70](https://github.com/JosuaPerez/clavelocal/issues/70)).
- **Revisar la accesibilidad** con lector de pantalla y teclado ([#71](https://github.com/JosuaPerez/clavelocal/issues/71)).
- **Probar en Linux y macOS** ([#72](https://github.com/JosuaPerez/clavelocal/issues/72)).
- **Revisar el diseño criptográfico** del formato `v2` ([#73](https://github.com/JosuaPerez/clavelocal/issues/73)).

Para preparar el entorno y enviar cambios:

```powershell
npm ci
npm test                          # pruebas unitarias
npx playwright install chromium   # una sola vez
npm run build
npm run test:e2e                  # pruebas de extremo a extremo
```

Lee [CONTRIBUTING.md](CONTRIBUTING.md) antes del primer PR: explica el flujo, las reglas para cambios de seguridad y dónde va cada cosa. Las vulnerabilidades se reportan en privado según [SECURITY.md](SECURITY.md), nunca en un issue público. Para el instalador de escritorio hacen falta además Rust y las herramientas de Tauri (`npm run desktop:build`).

## Documentación

| Documento | Para qué |
| --- | --- |
| [Modelo de amenazas](docs/THREAT_MODEL.md) | Qué protege ClaveLocal, qué no y por qué |
| [Decisiones de arquitectura (ADR)](docs/adr/) | Almacenamiento, Argon2id, perfiles y clave de recuperación |
| [Hoja de ruta](docs/ROADMAP.md) | Lo hecho y lo siguiente |
| [Importar desde otros gestores](docs/IMPORTAR.md) | Formatos admitidos y qué no se importa |
| [Actualizaciones](docs/UPDATES.md) | Cómo se actualiza y cómo se publican versiones firmadas |
| [Seguridad](docs/security/) | Auditoría interna y alcance para auditores externos |
| [Historial de cambios](CHANGELOG.md) | Qué cambió en cada versión |

## Principios

1. **Local primero:** la red no es necesaria para usar la bóveda.
2. **Privacidad verificable:** sin telemetría ni recopilación silenciosa.
3. **Seguridad comprensible:** decisiones documentadas y código fácil de revisar.
4. **Evolución abierta:** las mejoras se discuten en issues y pull requests.

## Licencia

MIT © 2026 Josua Perez. Consulta [LICENSE](LICENSE). Política de [privacidad](docs/PRIVACY.md) y de [firma de código](docs/CODE_SIGNING_POLICY.md).
