# Auditoría interna · diciembre de 2026

Revisión de seguridad hecha por el propio proyecto (con ayuda de un asistente de IA y la lista de comprobación finecomb) antes de publicar 0.8.0. **No sustituye la revisión independiente** que pide el [ADR 0003](../adr/0003-perfiles-y-clave-de-recuperacion.md) ni una auditoría externa; sirve para llegar a ella con los problemas evidentes resueltos.

## Conclusión y alcance

- **Repositorio:** `JosuaPerez/clavelocal`, rama `main` con los PR #63 a #67 (módulos `ui-*`, formato `v2`, clave de recuperación). Fecha: 2026-12-01.
- **Foco:** cifrado y formato `v2` (`vault.mjs`, `recovery-key.mjs`, `session.mjs`), flujos de recuperación (`ui-recovery.mjs`, `ui-forgot.mjs`), importadores (`csv.mjs`, `importers.mjs`, `ui-import.mjs`), perfiles (`profiles.mjs`), servidor local (`server.mjs`), parte nativa de Tauri (`src-tauri/src/*.rs`, `tauri.conf.json`) y actualizador.
- **Excluido:** `node_modules`, `dist`, `site`, `src-tauri/vendor` (GLib tiene su propio seguimiento en [GLIB_BACKPORT.md](../../security/GLIB_BACKPORT.md)), `work`.
- **Resultado:** **no se encontraron problemas de gravedad alta ni media** en el alcance revisado. Se encontraron y corrigieron dos de gravedad baja (abajo), y CodeQL había señalado antes tres alertas en el PR #65 que ya se corrigieron allí.

### Comprobaciones no hechas (deliberadamente)

| Comprobación | Motivo | Qué haría falta |
| --- | --- | --- |
| Lista finecomb completa (46 dimensiones, 78 especialidades, tablas de lenguajes, historial) | Se priorizó el foco para acotar el coste; se usaron las preguntas por objeto, las facetas de *validación y confianza* y *estado, tiempos y caminos*, y las especialidades 4.4 (criptografía), 4.3 (datos externos), 4.35 (apps cliente y actualización) y 4.14 (servidor local) | Una segunda pasada con el resto de facetas y dimensiones |
| Ejecución real en WebView2 (impresión, portapapeles nativo) | Solo hay evidencia de navegador (Edge/Chromium) y de compilación en CI | Pruebas manuales en la app instalada |
| Interfaz de Rust con `unsafe` en `clipboard.rs` frente a fallos del sistema | Revisión estática; no hay *fuzzing* nativo | Pruebas con el portapapeles bloqueado por otro proceso |
| Corte de energía durante el guardado | Fuera de alcance (ADR 0001) | Máquina virtual con apagado forzado |

## Problemas encontrados

### CL-2026-12-01 · La hoja de impresión podía dejar de aplicarse antes de imprimir

| Campo | Contenido |
| --- | --- |
| Ubicación | `ui-recovery.mjs`, `printRecoveryKey` |
| Síntoma y causa | La clase `print-recovery`, que oculta todo menos la hoja con la clave, se quitaba justo después de llamar a `window.print()`. Si el motor vuelve de `print()` antes de generar la impresión, se imprimiría la página completa: la clave (visible en el diálogo) y, detrás, sitios y usuarios de la bóveda (no las contraseñas, que se muestran enmascaradas) |
| Condiciones | Imprimir la clave de recuperación en un motor con impresión asíncrona |
| Evidencia | Estática. En Chromium `print()` bloquea; en WebView2 no está verificado |
| Impacto | Bajo: exposición de metadatos de la bóveda en papel o en un PDF elegido por la persona |
| Arreglo | La clase se retira en el evento `afterprint`. Prueba e2e que comprueba que sigue activa hasta ese evento |
| Gravedad / evidencia / estado | Baja / Verificado a mano en la app instalada 0.8.0 (WebView2): la vista previa muestra solo la hoja de la clave / **Corregido** |

### CL-2026-12-02 · Copia «en formato anterior» huérfana si falla el guardado al activar

| Campo | Contenido |
| --- | --- |
| Ubicación | `ui-recovery.mjs`, `commitRecovery` |
| Síntoma y causa | Al activar la recuperación desde `v1`, primero se escribe la ranura `.v1-backup` y después la bóveda `v2`. Si la segunda escritura fallaba (almacenamiento lleno), la bóveda seguía en `v1` pero quedaba la ranura, y el diálogo hablaba de una migración que no había ocurrido |
| Condiciones | Almacenamiento casi lleno en el momento de activar |
| Evidencia | Reproducida en e2e simulando `QuotaExceededError` solo para la clave de la bóveda |
| Impacto | Bajo: sin pérdida de datos (la ranura es una copia válida de la misma bóveda), pero información confusa |
| Arreglo | Si el guardado falla, se restaura el valor anterior de la ranura (o se borra). Prueba e2e nueva |
| Gravedad / evidencia / estado | Baja / Reproducida / **Corregido** |

### Ya corregidas en el PR #65 (alertas de CodeQL)

- Elección con sesgo de los grupos que se piden al confirmar la clave (`% 7` sobre un byte). Ahora se usa `secureShuffle` con muestreo por rechazo.
- La copia `v1` se construía a partir del objeto que también llevaba la clave maestra. Ahora se lee del almacenamiento bajo el Web Lock y la verificación devuelve solo la clave.

## Observaciones sin defecto (para el auditor externo)

- **AES-GCM no compromete la clave.** En `v2` hay dos envolturas de la misma clave de datos. Un archivo fabricado podría desenvolver claves distintas por cada camino y descifrar contenidos distintos (ataque tipo *invisible salamanders*). Requiere que la persona restaure un archivo de un atacante que no conoce su clave maestra, así que no da acceso a nada; solo podría mostrar contenidos distintos según la clave usada. Si se quiere cerrar, añadir al sobre un compromiso de la clave de datos (por ejemplo HMAC con una subclave derivada) y comprobarlo al abrir.
- **El AAD de los datos no incluye el id del usuario.** Intercambiar archivos entre usuarios del mismo equipo requiere acceso local y equivale a copiar archivos; ya está en el modelo de amenazas.
- **Validación de URL del actualizador** (`allowed_download`). Se aplica sobre `Url::as_str()`, ya normalizada (resuelve `..` y `%2e%2e`), y la instalación exige además la firma Minisign con la clave embebida. Sin hallazgos.
- **Servidor local.** Comprueba `Host` (evita *DNS rebinding*), solo `GET`/`HEAD`, lista cerrada de rutas y CSP estricta. Sin hallazgos.
- **Importadores.** Lineales en el tamaño de entrada, con límites de 4 MiB, 5.000 registros, 64 columnas y 8.192 caracteres por celda. No usan claves del archivo como nombres de propiedad. El *fuzzing* no encontró fallos.
- **Clave de recuperación en memoria.** El texto de la clave vive en el DOM y en cadenas de JavaScript hasta que se cierra el diálogo; JavaScript no permite borrar cadenas. Es el límite habitual de una app web y está documentado.

## Verificación

| Qué | Resultado |
| --- | --- |
| `npm test` | 136 pruebas, todas pasan (incluye 5 de *fuzzing* nuevas en `test/fuzz.test.mjs`) |
| *Fuzzing* ampliado (`CLAVELOCAL_FUZZ_ROUNDS=3000`, semillas 1, 77 y 4242) | 0 fallos. Cubre CSV, JSON de Bitwarden, mutaciones de sobres `v1` y `v2` y la clave de recuperación |
| `npm run test:e2e` (Edge local) | Pasa, incluidas 2 pruebas nuevas por los arreglos |
| CodeQL en CI | Sin alertas abiertas tras el PR #65 |

Para reproducir una semilla: `CLAVELOCAL_FUZZ_SEED=<semilla> CLAVELOCAL_FUZZ_ROUNDS=<rondas> node --test test/fuzz.test.mjs`.
