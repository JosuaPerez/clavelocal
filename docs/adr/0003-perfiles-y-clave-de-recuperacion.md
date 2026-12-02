# ADR 0003 · Varios perfiles locales y clave de recuperación

**Estado:** entrega 1 (perfiles) implementada en 0.7.0; entrega 2 (clave de recuperación y formato `v2`) publicada en 0.8.0. **Decisión del propietario (2026-12-02):** publicar 0.8.0 como versión experimental sin esperar la revisión de seguridad independiente que pedía el punto 8, porque no hay una fecha para conseguirla; la revisión sigue pendiente ([#73](https://github.com/JosuaPerez/clavelocal/issues/73)), las notas de la versión y el README lo dicen, y sus hallazgos se corregirán en una 0.8.x. Hecho antes de publicar: auditoría interna con fuzzing ([informe](../security/AUDITORIA-INTERNA-2026-12.md)). La entrega 1 no cambia el formato `clavelocal-v1` ni el cifrado. Una diferencia respecto al diseño: el índice guarda solo `{id, name}` y la clave de almacenamiento se deriva del id.

## Intención

El propietario quiere poder usar ClaveLocal con **varios usuarios** (por ejemplo, otro correo con sus propias contraseñas) y **no perder el acceso** si olvida su clave maestra. Su ejemplo: separar las contraseñas de un segundo correo de las del primero.

Decisiones ya tomadas en la conversación:

- Los usuarios son **bóvedas separadas**: cada uno tiene su nombre, su clave maestra y sus datos, y al abrir la app se elige con quién entrar. No es una bóveda única con varias cuentas de correo dentro.
- La recuperación será una **clave de recuperación** que el usuario guarda fuera de la app (opción R1). No existirá un restablecimiento sin esa clave.
- El trabajo se entrega **en dos pasos**: primero perfiles (no toca el cifrado), después la clave de recuperación (cambia el formato).

## Objetivos, no objetivos y antiobjetivos

**Objetivos**

1. Crear, elegir, renombrar y eliminar perfiles locales independientes, cada uno con su clave maestra.
2. Las bóvedas actuales siguen abriéndose sin migración forzosa y sin riesgo de pérdida de datos.
3. Poder recuperar el acceso con una clave de recuperación y fijar una clave maestra nueva.
4. Cambiar la clave maestra sin recifrar todos los datos.
5. Dejar un formato que admita después otra protección de la clave de datos (Windows Hello), sin otro cambio de formato.

**No objetivos**

- Cuentas en servidores, sincronización entre equipos o recuperación a través de un tercero.
- Compartir una bóveda entre varias personas, o acceso de un perfil a los datos de otro.
- Windows Hello, passkeys y Argon2id (ver `docs/LOCAL_PROFILE.md` y ADR 0002); solo se deja espacio en el formato.
- Fragmentar la clave de recuperación entre varias personas.

**Antiobjetivos** (si ocurre, el diseño ha fallado aunque «funcione»)

- La clave maestra o la clave de recuperación quedan guardadas en claro, en `localStorage`, en el portapapeles de forma persistente o en un registro.
- Abrir un perfil deja datos descifrados o la clave de datos accesibles para otro perfil.
- Un usuario con una bóveda actual pierde datos al actualizar, o no puede volver atrás a una copia anterior.
- La clave de recuperación se muestra más de una vez o se puede ver sin haber desbloqueado.

## Restricciones

- Sin JavaScript ni WebAssembly de terceros en tiempo de ejecución; solo Web Crypto.
- Los ids del DOM y las pruebas e2e existentes deben seguir valiendo salvo cambios explicados.
- Hoy hay una sola bóveda en `clavelocal.vault.v1`, con copia anterior en `clavelocal.vault.v1.previous`, nombre en `clavelocal.profile.v1`, fecha de última exportación en `clavelocal.last-export.v1`, tres indicadores de primeros pasos (`clavelocal.first-steps.*.v1`) y un bloqueo entre pestañas (Web Lock) con el nombre de la clave de almacenamiento. El identificador de la bóveda y esos indicadores son globales; el nombre del perfil también se guarda dentro de la bóveda cifrada.
- La clave que cifra hoy la bóveda se deriva directamente de la clave maestra (PBKDF2-SHA256, 600.000 iteraciones, AES-256-GCM, AAD `clavelocal:v1`). Por eso hoy no existe «restablecer» sin perder los datos.
- La app de escritorio comparte el almacenamiento del usuario de Windows; no hay cambios de arquitectura nativa.

## Enfoques considerados

### Cómo guardar varios perfiles

- **P1. Lista de perfiles con almacenamiento propio por perfil (elegida).** Un índice `clavelocal.profiles.v1` con `{id, nombre, clave de almacenamiento}`. La bóveda actual queda como primer perfil **sin moverla**; los nuevos usan `clavelocal.vault.v1.<id>`. Ventaja: cero migración de datos existentes. Coste: hay que parametrizar todo lo que hoy es global.
- **P2. Mover todo a un contenedor nuevo con todos los perfiles dentro.** Un solo valor con todas las bóvedas. Ventaja: orden. Coste: migración obligatoria y riesgo de pérdida, y un fallo de escritura afecta a todos.
- **P3. Un navegador o perfil de WebView por usuario.** No requiere código. Coste: la experiencia es mala y no sirve en escritorio.

### Cómo hacer posible la recuperación

- **R1. Clave de datos protegida dos veces (elegida).** Una clave aleatoria cifra la bóveda y queda protegida por la clave maestra y por una clave de recuperación. Ventaja: cambiar la clave maestra solo reenvuelve esa clave; admite otras protecciones en el futuro. Coste: formato nuevo `v2`, migración y revisión de seguridad.
- **R2. Guardar la clave maestra cifrada con la clave de recuperación.** Simple, pero la clave maestra viajaría dentro de un archivo auxiliar y no sirve para otras protecciones. Descartada.
- **R3. Sin recuperación, solo copias y advertencias.** No resuelve el problema. Descartada.

## Diseño

### Entrega 1 · Perfiles (versión 0.7.0, sin cambio de cifrado)

1. **Índice de perfiles.** `clavelocal.profiles.v1` guarda una lista `[{id, name}]`; el perfil original tiene id `main` y los demás un id aleatorio de 8 hexadecimales. La clave de almacenamiento **se deriva del id** (no se guarda), para que un índice manipulado no pueda apuntar a claves ajenas. Al abrir por primera vez con una bóveda existente se crea el índice con el perfil `main`, cuya clave de almacenamiento es `clavelocal.vault.v1` y se usa el nombre que ya tiene. El nombre no es un secreto (igual que hoy).
2. **Almacenamiento parametrizado.** `VaultStore` recibe la clave de almacenamiento; la copia anterior es `<clave>.previous` y el Web Lock usa el nombre de cada perfil. El nombre cacheado por perfil pasa del valor único `clavelocal.profile.v1` al índice. La fecha de última exportación y los indicadores de primeros pasos se guardan **por perfil** (sufijo con el `id`; el perfil original conserva sus claves actuales).
3. **Pantalla de acceso.** Si hay un solo perfil, se ve como hoy («Hola, nombre» y clave). Con varios aparece una selección de perfiles y la clave del elegido; «Añadir usuario» siempre está disponible. Crear un perfil usa el flujo actual de creación (nombre y clave maestra, con la comprobación de fortaleza existente). Al crear uno, no se descifra ni se toca ningún otro perfil.
4. **Cambiar de usuario.** Una acción en el menú bloquea la bóveda (limpiando el estado en memoria, como el bloqueo actual) y muestra la selección.
5. **Renombrar y eliminar.** Renombrar sigue en «Mi perfil» y actualiza el índice. Eliminar un perfil borra su bóveda, su copia anterior y sus indicadores locales. **Se puede hacer sin desbloquearlo** (por si se olvidó su clave y no hay clave de recuperación), pero exige escribir el nombre del perfil para confirmar y avisa de que los datos se pierden para siempre; si el perfil está desbloqueado, además recuerda exportar una copia antes. También se puede eliminar el último perfil: la app vuelve al primer acceso (hoy no existe un «restablecer» en la app). *(Decisión del diseñador, ver «Decisiones tomadas por el diseñador».)*
6. **Aislamiento.** Cada perfil tiene su clave, su salt y su sesión; el desbloqueo de uno no da acceso a otro. Los límites (por ejemplo, máximo de 10 perfiles) se aplican al leer el índice, y un índice dañado nunca impide abrir las bóvedas: se reconstruye desde las claves `clavelocal.vault.v1.*` que existan. Los nombres solo existen cifrados dentro de cada bóveda, así que un perfil reconstruido aparece como «Perfil 2», «Perfil 3»… y recupera su nombre real al desbloquearse. El perfil original conserva su nombre cacheado.
7. **Importación y exportación.** Exportar y restaurar siguen actuando sobre el perfil abierto. La restauración mantiene su comportamiento actual (reemplaza la bóveda del perfil abierto tras confirmar) y después resincroniza el nombre del índice con el de la bóveda restaurada. En la entrega 2 añade avisos: restaurar una copia `v1` sobre un perfil `v2` desactiva su clave de recuperación, y restaurar una copia `v2` trae sus propias claves (la clave maestra y la de recuperación de esa copia).
8. **Pruebas.** Unitarias del índice (creación, migración de la bóveda existente, índice dañado) y e2e de crear un segundo perfil, cambiar de usuario, que los datos no se mezclen, renombrar, eliminar y conservar la bóveda original.

### Entrega 2 · Clave de recuperación (versión 0.8.0, formato `clavelocal-v2`)

1. **Formato `v2`.** La bóveda se cifra con una **clave de datos** aleatoria de 256 bits (AES-256-GCM, AAD `clavelocal:v2`). El sobre guarda la clave de datos cifrada por separado en una lista de «envolturas»: una `master` y, si está activada, una `recovery`. Cada envoltura es AES-GCM con su propia clave de envoltura y su propio IV, con un AAD distinto para cada tipo. Un sobre `v1` se sigue leyendo; `v2` solo lo lee esta versión y las posteriores.
2. **Envoltura `master`.** Se deriva de la clave maestra con PBKDF2-SHA256 (600.000 iteraciones y salt propio, como hoy). **Cambiar la clave maestra solo reescribe esta envoltura**, no los datos.
3. **Clave de recuperación.** Se genera con `crypto.getRandomValues`: 160 bits, mostrados en base32 en grupos de cuatro caracteres con un carácter de verificación para detectar errores de tecleo. La envoltura `recovery` usa una clave derivada con HKDF-SHA256 a partir de esa clave (que ya tiene entropía alta, por lo que no se estira con PBKDF2). **La clave de recuperación nunca se guarda** (ni cifrada ni en claro); solo se guarda su envoltura.
4. **Activación.** Se ofrece desde «Seguridad» tras desbloquear, y solo con el perfil abierto. Se muestra **una sola vez**, con opción de imprimir o copiar (el portapapeles se limpia como en el resto de la app), y la activación solo se completa cuando el usuario confirma que la guardó (por ejemplo, reescribiendo unos caracteres pedidos al azar). Antes de activar se recomienda exportar una copia. Se crea el sobre `v2` y la bóveda `v1` anterior se guarda además en una ranura propia (`<clave>.v1-backup`) que **no se rota** con los guardados siguientes, para poder volver atrás; se borra cuando el usuario lo pide o tras 90 días (valor orientativo).
5. **Uso.** En la pantalla de acceso, «Olvidé mi clave» pide la clave de recuperación. Si abre, se fuerza a fijar **inmediatamente** una clave maestra nueva (con la comprobación de fortaleza) y se invalida la clave de recuperación usada **rotando también la clave de datos** (se recifra la bóveda una vez, que es barato) y ofreciendo generar otra; no se abre la bóveda sin completar ese paso. Un error de recuperación no revela si la clave estaba mal escrita o era de otra bóveda.
6. **Regenerar o desactivar.** Desde «Seguridad», con el perfil abierto, se puede generar otra clave de recuperación (la anterior deja de servir) o quitar la envoltura.
7. **Migración.** Nunca automática. Un perfil `v1` sigue funcionando igual hasta que el usuario active la recuperación. La exportación de un perfil `v2` lo avisa: las versiones anteriores a 0.8.0 no podrán abrir esa copia.
8. **Pruebas y revisión.** Unitarias de envolturas (apertura con cada una, cambio de clave maestra sin recifrar, clave errónea, sobre manipulado o con envolturas desordenadas, límites del archivo), pruebas de compatibilidad con copias `v1`, e2e del flujo completo (activar, olvidar clave, recuperar, fijar clave nueva) y una revisión de seguridad independiente antes de publicar. Se actualiza `docs/THREAT_MODEL.md` con el riesgo de que la clave de recuperación se guarde mal o se pierda.

### Lo que queda para quien construya

Nombres internos y estructura de módulos, textos exactos de interfaz, el aspecto de la selección de perfiles y de la pantalla de la clave de recuperación, cómo imprimir, valores de límites razonables y el orden de las tareas. Se mantienen los ids existentes del DOM.

## Decisiones tomadas por el diseñador

Tras la revisión de un lector independiente, estas son mis decisiones; revísalas:

1. **Eliminar sin desbloquear:** permitido, con escribir el nombre y aviso de pérdida. Alternativa: exigir desbloqueo, pero un perfil con clave olvidada quedaría inborrable.
2. **Restaurar copias de otra versión u otro perfil:** se permite con aviso claro; no se bloquea.
3. **Volver atrás tras activar la recuperación:** se conserva la copia `v1` en una ranura sin rotar y se pide exportar antes.
4. **Rotación de la clave de datos:** al usar la clave de recuperación se rota; al cambiar la clave maestra solo se reenvuelve.
5. **Nombres tras reconstruir el índice:** nombre provisional hasta desbloquear.

## Decisiones de implementación (entrega 2)

Tomadas al construir; no cambian el diseño anterior.

- **Sobre `v2`:** `{format, cipher: {name, iv, data}, wraps: [...]}`. Cada envoltura es `{type, kdf, iv, data}`: `master` con PBKDF2-SHA256 (600.000 iteraciones, salt de 16 bytes) y `recovery` con HKDF-SHA256 (salt de 16 bytes, `info` `clavelocal:v2:recovery`). AAD: `clavelocal:v2` para los datos y `clavelocal:v2:wrap:<tipo>` para cada envoltura, de modo que una envoltura no sirve con otra etiqueta. La validación es estricta (campos exactos, una sola `master`, como mucho una `recovery`, tamaños fijos) y se hace antes de derivar ninguna clave; el tamaño total se comprueba antes de decodificar.
- **Clave de datos en memoria:** la sesión solo conserva una `CryptoKey` no extraíble. Los bytes de la clave de datos existen únicamente dentro de las funciones que envuelven o desenvuelven y se ponen a cero al terminar. Por eso **activar, regenerar o desactivar la recuperación piden la clave maestra**.
- **Clave de recuperación:** 20 bytes en base32 de Crockford (sin I, L, O ni U) en grupos de cuatro, más un carácter de verificación tomado de SHA-256 de los bytes. Al escribirla se aceptan minúsculas, espacios y las confusiones O/0 e I/L/1. El carácter de verificación solo detecta errores de tecleo y no dice nada de ninguna bóveda.
- **Bóvedas nuevas:** se crean en `v1`, igual que en 0.7.0, hasta que el usuario activa la recuperación (la migración nunca es automática).
- **Restaurar:** una copia `v2` se guarda tal cual, con sus propias envolturas; una `v1` se recifra con salt nuevo como hasta ahora. El diálogo avisa si la copia trae su propia clave de recuperación o si la del usuario dejará de servir.

## Riesgos y cómo se tratan

| Riesgo | Tratamiento |
|---|---|
| Pérdida de datos al parametrizar el almacenamiento | La bóveda original no se mueve; pruebas de que sigue abriéndose y de que un índice dañado se reconstruye |
| Usuario guarda mal la clave de recuperación | Confirmación al activar, aviso permanente en «Seguridad» y documentación; sin ella, la pérdida de la clave maestra sigue siendo irrecuperable |
| Compatibilidad hacia atrás de las copias `v2` | Aviso al exportar y mantener la lectura de `v1` |
| Ataque por sobres manipulados (envolturas duplicadas, parámetros extremos) | Validación estricta de tipos, número y tamaños antes de derivar claves |
| Quien tenga la clave de recuperación y el archivo puede abrir la bóveda | Se explica al usuario: equivale a una segunda clave maestra y debe guardarse igual de bien |
| Copias antiguas siguen abriéndose con claves antiguas | Cambiar la clave maestra solo reenvuelve la clave de datos (las copias previas siguen abriéndose con la clave maestra vieja); usar o regenerar la recuperación rota la clave de datos. Se documenta en `docs/THREAT_MODEL.md` y se avisa en la interfaz |

## Entregas y publicación

Cada entrega es una serie de PR pequeños con pruebas y se publica como versión aparte (0.7.0 y 0.8.0) con el proceso de firma actual. La entrega 2 no empieza hasta cerrar la 1.
