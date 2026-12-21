# ClaveLocal: instrucciones para agentes

Gestor de contraseñas local, sin cuenta ni servidor. Proyecto de aprendizaje, abierto y documentado.
El README explica el proyecto; este archivo solo recoge las reglas de trabajo.

## Estructura

- `src/core/`: lógica sin DOM (cifrado, formato de bóveda, perfiles, importadores). Aquí van las pruebas unitarias.
- `src/ui/`: pantallas y diálogos. `src/app.js` las une; `src/ui/context.mjs` guarda el estado compartido.
- `src-tauri/`: app de escritorio para Windows (Rust, Tauri 2). El portapapeles nativo está en `src/clipboard.rs`.
- `docs/adr/`: decisiones de diseño. `docs/THREAT_MODEL.md`: qué se protege y qué no.

## Comandos

- Pruebas unitarias: `npm test`
- Pruebas e2e: `npm run test:e2e`. En este equipo, con Edge:
  `CLAVELOCAL_BROWSER="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" npm run test:e2e`
- Servidor local: `npm start`. Compilación de la demo: `npm run build`.
- No hay `cargo` instalado en este equipo: el código Rust lo compila y prueba la CI de Windows (`windows.yml`).

## Reglas de seguridad

- Nunca leas, muestres ni pidas `.private/updater.key` ni su contraseña. La firma la hace el dueño en su equipo.
- Nunca subas `tampered-test.exe` a una release: es un archivo de prueba que debe fallar la verificación.
- Los errores de cifrado, de formato o de almacenamiento deben fallar cerrados: no devuelvas una bóveda vacía, `null` ni un valor por defecto que oculte el fallo.
- Ningún secreto (contraseña maestra, clave de datos, clave de recuperación) va a `localStorage`, a registros ni a mensajes de error.
- Un cambio en el formato de la bóveda (`clavelocal-v1`, `clavelocal-v2`) necesita pruebas en `test/vault-v2.test.mjs` o `test/fuzz.test.mjs`, y una nota en el ADR correspondiente.
- No ejecutes en local el código de PRs de colaboradores externos: revísalo leyendo el diff.

## Git y PRs

- Archivos con fin de línea CRLF: consérvalo al editar.
- Commits con la identidad del dueño:
  `git -c user.name="Josua Perez" -c user.email="88561516+JosuaPerez@users.noreply.github.com" commit ...`
- Ramas `claude/<tema>`, nunca commits directos en `main`.
- Mezcla solo con la aprobación explícita del dueño: `gh pr merge N --merge --admin`.
- No publiques comentarios en PRs ni issues sin que el dueño apruebe el texto.
- Documentación y mensajes de commit en español.

## Antes de dar algo por terminado

1. `npm test` pasa.
2. Si cambió la interfaz, `npm run test:e2e` pasa.
3. Si cambió algo visible para el usuario, `CHANGELOG.md` lo recoge.
4. Si cambió el modelo de amenazas o una decisión de diseño, `docs/THREAT_MODEL.md` o el ADR lo recogen.
