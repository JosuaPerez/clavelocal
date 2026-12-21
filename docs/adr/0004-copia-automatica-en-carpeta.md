# ADR 0004 · Copia automática cifrada en una carpeta elegida

**Estado:** propuesto para 0.9. Diseño aprobado por el propietario el 2026-12-20; falta implementarlo.

## Intención

Hoy la bóveda vive en el perfil de WebView2 ([ADR 0001](0001-almacenamiento-nativo.md)), y la única copia de seguridad es la descarga manual de un JSON cifrado. Desde la 0.5, la app recuerda hacerla cada 30 días. Si se borra el perfil de WebView2 o el disco falla, solo se conserva lo que la persona haya exportado a mano.

Esta decisión añade una copia automática a una carpeta que elige la persona, normalmente un USB o un segundo disco. El objetivo es que una pérdida del equipo o del perfil cueste, como mucho, los cambios hechos desde la última vez que la carpeta estuvo conectada.

## Objetivos, no objetivos y antiobjetivos

**Objetivos**
- Escribir copias cifradas sin intervención, con el mismo formato que la exportación manual, de modo que el flujo de restauración actual las abra.
- Funcionar bien con un USB que no siempre está conectado: dejar la copia pendiente y reintentarla más tarde sin molestar.
- No escribir nunca en un disco distinto del que se eligió, aunque Windows le asigne la misma letra.
- Que las copias antiguas no sigan abriéndose con claves que la persona ya cambió.

**No objetivos**
- Sincronizar entre equipos o copiar a la nube.
- El modo navegador. Su API de carpetas pide permiso en cada sesión y no está en todos los navegadores.
- Sustituir el almacenamiento en WebView2. Eso es el ADR 0001 y sigue pendiente de sus pruebas.

**Antiobjetivos**: sería un fracaso aunque funcionara.
- Restaurar una copia sola, sin que la persona lo pida y escriba la clave.
- Bloquear el uso de la bóveda o mostrar errores insistentes porque el USB no está conectado.
- Que la interfaz web pueda escribir en una ruta arbitraria del equipo.
- Que una copia a medias reemplace a una buena.

## Restricciones

- El cifrado y el descifrado siguen en Web Crypto. Rust solo recibe el sobre ya cifrado y nunca la clave maestra, la de recuperación ni la de datos.
- La app tiene hoy tres comandos IPC: `copy_secret`, `check_update` e `install_update`. Cada comando nuevo amplía lo que un contenido web comprometido podría pedir, así que deben ser pocos y no aceptar rutas.
- Los límites de tamaño del sobre (4 MiB) y la validación estricta de `clavelocal-v1` y `clavelocal-v2` siguen valiendo. Rust no confía en lo que recibe.
- Los archivos del proyecto usan CRLF. Las copias son JSON y no importa su fin de línea.

## Enfoques considerados

| Enfoque | Ventajas | Costes y riesgos | Decisión |
| --- | --- | --- | --- |
| **Rust elige y recuerda la carpeta**; la interfaz solo entrega el sobre cifrado | La ruta nunca cruza el IPC. Rust puede comprobar el marcador, escribir sin dejar archivos a medias y rotar las copias. | Requiere un selector de carpetas nativo y tres o cuatro comandos nuevos. | **Elegido** |
| La interfaz pasa la ruta en cada copia | Menos código en Rust. | Un contenido web comprometido podría escribir JSON en cualquier carpeta del usuario. | Descartado |
| API de carpetas del navegador (File System Access) | Serviría también en el modo navegador. | Pide permiso en cada sesión, no existe en todos los navegadores y su comportamiento en WebView2 no está verificado. | Descartado |

## Diseño

### Lo que ve la persona

- En Ajustes, la sección «Copia automática en una carpeta» tiene el botón «Elegir carpeta». Se abre el selector nativo de Windows. Al elegir, la app muestra la ruta y escribe la primera copia.
- El estado se ve en la misma sección, por ejemplo: «Última copia: hoy, 10:42» o «Última copia: hace 3 días · pendiente, conecta el disco». Hay también un botón «Copiar ahora» y otro «Dejar de copiar».
- Si la carpeta falta, no hay ventanas emergentes. Solo el estado «pendiente» en Ajustes y una línea discreta en el aviso de copia de seguridad que ya existe.
- Mientras la copia automática esté al día, el recordatorio de exportación de 30 días no aparece. Si no lo está, sí.

### Cuándo se copia

- Después de cada guardado correcto de la bóveda, agrupando los guardados seguidos: la copia se pide cuando pasan 30 segundos sin cambios nuevos.
- Al bloquear la bóveda, si hay cambios sin copiar.
- Al desbloquear, si quedó una copia pendiente.
- No se copia al cerrar la ventana: el último guardado ya pidió su copia, y depender del cierre de WebView2 no es fiable.
- Una copia que no se puede escribir queda pendiente y se reintenta en el siguiente guardado, bloqueo o desbloqueo. No hay reintentos en bucle.

### Carpeta y marcador

- Rust abre el selector desde su propio comando, sin conceder permisos de diálogo a la interfaz web.
- Al elegir una carpeta, Rust crea en ella el archivo `.clavelocal-copias` con un identificador aleatorio de 128 bits. Guarda la ruta y el identificador en un archivo de configuración dentro de la carpeta de datos de la app, fuera del perfil de WebView2.
- Antes de cada copia, Rust comprueba que la carpeta existe y que el marcador contiene el identificador guardado. Si el marcador falta o no coincide, por ejemplo porque otro USB recibió la misma letra, no escribe nada y devuelve el estado «otra carpeta o disco»; la persona tendrá que elegir la carpeta de nuevo.
- Rust rechaza las carpetas de sistema y la propia carpeta de datos de la app.

### Archivos y escritura

- Cada copia es el sobre cifrado tal como está guardado (`clavelocal-v1` o `clavelocal-v2`), el mismo contenido que la exportación manual.
- Nombre: `clavelocal-<id del perfil>-<fecha y hora UTC>.json`. Se usa el identificador del perfil y no su nombre, para que un USB perdido no revele los nombres de los perfiles. El perfil principal usa `principal`.
- Escritura: primero un temporal en la misma carpeta, que se vuelca a disco, se vuelve a leer y se compara byte a byte. Solo entonces se renombra al nombre final. Si algo falla, se borra el temporal y la copia queda pendiente. Una copia nueva nunca sobrescribe un archivo existente.
- Rust valida el sobre antes de escribirlo: tamaño máximo, JSON válido y uno de los dos formatos conocidos. No intenta descifrarlo.
- Se conservan las **10 copias más recientes por perfil**. Las más antiguas se borran solo después de verificar la nueva.

### Copias con claves anteriores

Cada copia contiene las envolturas que la bóveda tenía al escribirse. Una copia de antes de cambiar la clave maestra se abre con la clave anterior. Una copia de antes de regenerar o desactivar la clave de recuperación se abre con la clave de recuperación anterior. Si esa clave se perdió o alguien la vio, esas copias siguen siendo un riesgo.

- Después de cambiar la clave maestra, regenerar o desactivar la clave de recuperación, o recuperar el acceso con «Olvidé mi clave», la app pide una copia nueva y marca las anteriores de ese perfil para borrarlas.
- Las borra en cuanto la copia nueva queda verificada. Si la carpeta no está disponible, el borrado queda pendiente y Ajustes muestra: «Hay copias con tu clave anterior en la carpeta de copias. Se borrarán cuando conectes el disco».
- El ADR no promete un borrado seguro: en un USB o un SSD el borrado no garantiza que los bytes desaparezcan del soporte. El modelo de amenazas lo dirá.

### Restaurar

Nunca ocurre automáticamente. La persona usa el flujo de restauración actual, elige el archivo y escribe la clave correspondiente. La app no lista ni abre las copias de la carpeta por su cuenta.

### Varios perfiles

Todos los perfiles del equipo comparten la misma carpeta y la misma configuración. Cada perfil copia solo cuando está desbloqueado, porque solo entonces la app tiene su sobre recién guardado. La rotación de 10 copias es por perfil.

### Comandos IPC nuevos

Ninguno acepta rutas.

| Comando | Recibe | Devuelve |
| --- | --- | --- |
| `backup_choose_folder` | nada | la ruta elegida o «cancelado» |
| `backup_status` | nada | ruta, si está disponible, si el marcador coincide |
| `backup_write` | id de perfil validado, sobre cifrado y si hay que borrar las copias anteriores | «escrita», «pendiente» u «otra carpeta o disco», sin detalles internos del error |
| `backup_disable` | nada | nada; olvida la configuración y deja las copias y el marcador en la carpeta |

`backup_write` limita el tamaño del mensaje antes de leerlo, admite una sola escritura a la vez y rechaza llamadas demasiado seguidas.

### Lo que queda para quien construya

- La forma exacta de los textos y del estado en Ajustes, siguiendo el estilo actual.
- Cómo se abre el selector nativo: `tauri-plugin-dialog` llamado solo desde Rust u otra biblioteca equivalente. Se elige la que añada menos dependencias.
- El límite concreto de frecuencia de `backup_write`.
- Dónde se guarda en la interfaz el estado «pendiente», que no es secreto: en la misma zona de `localStorage` que los demás avisos del perfil.

## Riesgos y cómo se tratan

| Riesgo | Tratamiento |
| --- | --- |
| Se pierde o roban el USB | Quien lo tenga puede intentar adivinar la clave sin conexión, igual que con una exportación manual. Lo protegen la clave maestra y PBKDF2 (600.000 iteraciones). El modelo de amenazas y la ayuda de Ajustes lo explican. |
| Copias con claves viejas | Se borran tras la primera copia verificada con la clave nueva, y el aviso se mantiene mientras siguen ahí. |
| Otro USB con la misma letra | El marcador con identificador aleatorio impide escribir en él. |
| Disco lleno o USB retirado a mitad de copia | El temporal nunca reemplaza nada: la copia queda pendiente y la anterior sigue intacta. |
| Contenido web comprometido | Solo puede pedir copias del sobre que entrega, a la carpeta ya elegida, dentro del límite de tamaño y frecuencia. No elige rutas ni lee archivos. Podría escribir copias falsas o pedir que se borren las anteriores. Aun así, una copia falsa no se abre con la clave real, y las 10 más recientes dan margen. |
| La persona cree que tiene copias y no es así | Ajustes muestra la fecha de la última copia y el recordatorio de 30 días vuelve si la copia automática no está al día. |

## Plan de pruebas

- **Unidad (Node):** cuándo se pide una copia (agrupar guardados, bloquear, desbloquear, pendiente) y la marca de copias con claves anteriores tras cada cambio de clave.
- **Rust:** validación del sobre, marcador ausente o distinto, nombres sin sobrescribir, temporal sin renombrar cuando falla la verificación, rotación de 10 por perfil y borrado de las copias anteriores solo tras verificar la nueva.
- **e2e:** el estado de Ajustes con la carpeta disponible, pendiente y con otra carpeta, usando un doble de los comandos en el modo de pruebas.
- **Manual en Windows:** con un USB real, conectar y desconectar, cambiar la letra con otro USB, retirarlo durante una copia, llenar el disco, y restaurar una copia con el flujo actual.

## Entregas

1. **Rust:** configuración, marcador, `backup_choose_folder`, `backup_status` y `backup_disable`, con pruebas.
2. **Escritura:** `backup_write` con temporal, verificación y rotación, con pruebas.
3. **Interfaz:** la sección de Ajustes, cuándo se copia, el borrado de copias con claves anteriores y el ajuste del recordatorio de exportación. Además, actualizar `docs/THREAT_MODEL.md`, `CHANGELOG.md` y las notas de la 0.9.
