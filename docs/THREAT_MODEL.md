# Modelo de amenazas · 0.3

## Qué protegemos

Entradas, notas y clave maestra frente a la lectura del archivo de bóveda cuando está bloqueado. AES-256-GCM autentica el ciphertext; PBKDF2-SHA256 deriva una clave no exportable, con salt de 16 bytes e IV nuevo de 12 bytes por escritura. La clave maestra no se persiste. Las bóvedas de 310.000 iteraciones se verifican antes de migrar a 600.000, dejando una copia cifrada anterior.

## Límites

- Desbloquear una bóveda de 600.000 iteraciones no escribe el archivo ni rota `.previous`; un perfil ausente se guarda solo al completarlo. La misma clave y salt se reutilizan entre sesiones; cada cifrado genera un IV aleatorio de 96 bits. No se rota la clave por abrir. El presupuesto de IV aleatorios bajo una clave es finito: el límite de 2^32 invocaciones de [NIST SP 800-38D §8.3](https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf) no debe tratarse como garantía de ausencia de colisiones. Esta app limita entradas, pero no cuenta cifrados de por vida.
- Al migrar desde 310.000 se guardan nuevos parámetros solo si la escritura tiene éxito. Si falla, se abre con clave, salt e iteraciones originales, usados también en las ediciones posteriores. Los conflictos entre ventanas no se tratan como fallos recuperables de migración.
- La copia anterior rota solo con escrituras reales. `localStorage` no ofrece una transacción de dos claves: si falla la escritura principal, se intenta restaurar `.previous`. Si también falla esa restauración, la principal permanece intacta, pero `.previous` pudo cambiar; se informa y se recomienda exportar. Si falla escribir la copia, se aborta antes de tocar la principal. Las copias comparten el límite de espacio del almacenamiento local.

- Malware, keyloggers, extensiones privilegiadas, acceso al proceso y una sesión desbloqueada quedan fuera de esa protección. No hay garantía de borrado físico de memoria JavaScript ni de historial del portapapeles de Windows.
- El bloqueo vacía campos y listas y elimina referencias de la sesión. No cancela la limpieza pendiente del portapapeles, que conserva solo un digest y plazo. Se activa por inactividad y al ocultar el documento. No se promete integración con suspensión/bloqueo de sesión de Windows en esta versión.
- La bóveda local cifrada puede ser copiada y atacada offline. Una clave maestra larga y única es esencial; limitar intentos en la interfaz no detiene ese ataque.
- La copia anterior está en el mismo dispositivo: ayuda a recuperar una escritura, pero no sustituye una copia externa cifrada. Se descarga desde Ayuda, incluso con la bóveda bloqueada. Limpiar datos del navegador/WebView o perder el equipo puede destruir ambas.
- Los metadatos del envoltorio se validan estrictamente; importaciones se descifran y validan antes de reemplazar. Se permiten solo factores KDF conocidos para evitar trabajo arbitrario. El tamaño máximo es 4 MiB y 5.000 entradas.
- Escrituras usan Web Locks y comparación de versión almacenada. Se rechazan ventanas obsoletas y se bloquea al recibir cambios de almacenamiento.

## Recordatorio de copia cifrada

Al crear, restaurar o cambiar la clave se descarta la fecha anterior del recordatorio de copia. La fecha de la última descarga solicitada se guarda como un instante ISO en `clavelocal.last-export.v1`, fuera de la bóveda, sin rutas ni secretos. El dato local puede borrarse o alterarse y su pérdida solo afecta al aviso. La solicitud de descarga no demuestra que el archivo se haya guardado ni que esté disponible en otro dispositivo.

## Claves elegidas por el usuario

Al crear una bóveda se exige un mínimo de 12 caracteres visibles (grupos de grafemas) y se detectan claves comunes, estructuras triviales y coincidencias con el nombre de usuario completo. La comprobación usa una lista local pequeña curada por el proyecto y reglas deterministas. Una base común seguida o precedida de hasta 24 dígitos, signos o símbolos se trata como variante de esa base; una clave poco común con una cola numérica larga puede bloquearse aunque no sea débil (falso positivo aceptado, conservador). Reduce elecciones obvias y no anuncia bits de entropía. Una clave mediocre que pasa el filtro sigue expuesta a un ataque offline si alguien obtiene la bóveda cifrada. El desbloqueo de copias existentes conserva su clave, y guardar una entrada o importar CSV sigue admitiendo contraseñas débiles.

## Cambio de clave maestra

Cambiar la clave requiere una bóveda abierta, verificar la clave actual contra la versión que conoce esa sesión y aplicar el filtro de creación a la clave nueva. Se cifra la bóveda completa (incluidos perfil y ajustes) con un salt nuevo y 600.000 iteraciones, incluso si la sesión venía de una migración fallida. Bajo el Web Lock se comprueba la vigencia de la sesión, se escribe con el compare-and-swap habitual, se comprueba la lectura del mismo contenido y se activa la clave nueva en la sesión en el mismo tramo síncrono. Bloquear o cancelar antes de escribir detiene la operación. Si se bloquea inmediatamente después de guardar, ya rige la clave nueva. Si no puede verificarse la lectura posterior, se bloquea y se avisa que el resultado no pudo confirmarse.

La rotación mantiene en `.previous` el envoltorio anterior. Esa copia y las exportaciones hechas con la clave anterior siguen expuestas si alguien conoce o adivina esa clave. Tras cambiarla se ofrece descargar una copia nueva y eliminar explícitamente la copia local que dejó la rotación. La eliminación comprueba que sea la misma copia bajo el Web Lock, pide confirmación y no afecta a archivos externos ni garantiza borrado físico. Las escrituras posteriores pueden rotar `.previous` de nuevo. La rotación no remedia una copia previamente robada ni protege frente a malware en el equipo.

En una bóveda `v2` (con clave de recuperación activada en algún momento) cambiar la clave maestra solo reescribe la envoltura `master` de la clave de datos; los datos cifrados y la envoltura de recuperación no cambian. Las copias anteriores siguen abriéndose con la clave maestra anterior, igual que en `v1`.

## Clave de recuperación

Desde 0.8.0 cada usuario puede activar una clave de recuperación. La bóveda pasa al formato `clavelocal-v2`: una clave de datos aleatoria cifra la bóveda y queda envuelta por la clave maestra (PBKDF2-SHA256, 600.000 iteraciones) y por la clave de recuperación (160 bits aleatorios, HKDF-SHA256). La clave de recuperación no se estira porque ya tiene entropía alta; quien tenga una copia de la bóveda no puede adivinarla de forma práctica. Detalles del formato en el [ADR 0003](adr/0003-perfiles-y-clave-de-recuperacion.md#decisiones-de-implementación-entrega-2).

- **Es una segunda clave maestra.** Quien tenga la clave de recuperación y una copia de la bóveda (el archivo local, `.previous` o una exportación hecha mientras esa clave estaba activa) puede abrirla. Se debe guardar fuera del equipo y con el mismo cuidado que la clave maestra.
- **Se muestra una sola vez y nunca se guarda**, ni cifrada ni en claro; solo se guarda su envoltura. Para activarla hay que verificar la clave maestra y reescribir dos grupos elegidos al azar. Cerrar el diálogo o bloquear la bóveda la descarta.
- **Copiar e imprimir** la exponen fuera de la app: el portapapeles se limpia como en el resto de la app cuando el sistema lo permite, y la impresión puede quedar en colas o archivos del sistema de impresión, que la app no controla.
- **Generar otra o desactivarla** crea una clave de datos nueva y recifra la bóveda. La clave anterior deja de abrir la bóveda actual, pero **sigue abriendo las copias** que se hicieron mientras era válida.
- **Usarla («Olvidé mi clave»)** no abre la bóveda hasta fijar una clave maestra nueva con la comprobación habitual. Al guardarla se crea una clave de datos nueva sin envoltura de recuperación, de modo que la clave usada deja de abrir la bóveda actual. La copia `.previous` y las exportaciones anteriores siguen abriéndose con ella; la app lo avisa y ofrece eliminar la copia local y generar una clave nueva. Un error de tecleo se detecta por el carácter de verificación; una clave bien formada que no abre da siempre el mismo mensaje, sea de otra bóveda o no. El enlace solo aparece cuando la bóveda guardada tiene envoltura de recuperación, algo que cualquiera con acceso al archivo ya puede ver.
- **Perderla** no empeora la situación previa: sin ella, olvidar la clave maestra sigue siendo irrecuperable.
- La sesión solo guarda una `CryptoKey` no extraíble de la clave de datos; sus bytes se ponen a cero después de envolver o desenvolver. Por eso activar, regenerar y desactivar piden la clave maestra.
- Al activarla por primera vez, la bóveda `v1` se conserva en `<clave>.v1-backup`, que no se rota, para poder volver a una versión anterior a 0.8.0. Se abre con la clave maestra de entonces y se borra a los 90 días o cuando el usuario lo pide. Las versiones anteriores a 0.8.0 no abren copias `v2`.

## Salud de la bóveda

La vista de salud analiza la bóveda abierta en memoria y no usa red ni almacenamiento: no guarda hashes, mapas ni resultados, y solo escribe en el DOM nombres de sitio y usuario, nunca contraseñas. Se limpia al cerrarla y al bloquear. Marca como cortas o predecibles las claves que el filtro de creación bloquearía, como repetidas las contraseñas idénticas entre entradas y como "sin editar" las entradas cuya fecha de edición supera 365 días; esa fecha cambia con cualquier edición, no solo con la contraseña. No detecta filtraciones en otros servicios, y quien tenga la bóveda abierta ya puede ver esas contraseñas.

## Generador de frases

El modo "Frase" elige de 4 a 10 palabras con `crypto.getRandomValues` mediante muestreo uniforme con rechazo (sin sesgo de módulo) desde una lista de 2.048 palabras en español escrita para este proyecto bajo su licencia MIT; la lista está en el código, es pública y su hash se comprueba en las pruebas. Como cada palabra se elige de forma uniforme e independiente, la interfaz puede mostrar un número exacto de bits (11 por palabra, más unos 3,3 si se añade un dígito). Ese cálculo solo vale para frases generadas así: no se aplica a claves elegidas por personas, y sustituir o reordenar palabras lo invalida. Quien conozca la lista conoce el espacio de búsqueda; la seguridad depende del número de palabras, no de que la lista sea secreta. Las frases no se guardan ni se registran, y la salida se borra al cerrar el diálogo.

## Aplicación y distribución

El escritorio empaqueta recursos locales con Tauri, sin APIs genéricas de shell, archivos ni HTTP expuestas al contenido web. La bóveda usa almacenamiento cifrado del WebView del usuario. La CSP no autoriza scripts remotos; en escritorio admite únicamente el IPC nativo requerido por dos comandos de actualización y `copy_secret`. La web pública es una demo separada, sin formularios habilitados para secretos reales; no distribuye la app real por HTTP.

La bóveda y su copia anterior comparten el perfil del WebView y su cuota. El [ADR de almacenamiento nativo](adr/0001-almacenamiento-nativo.md) compara opciones para separar esos datos y documenta las pruebas pendientes antes de decidir.

## Modo navegador local

El navegador asigna `localStorage` al origen fijo `http://127.0.0.1:4173`. Si otro proceso ocupa ese puerto antes que ClaveLocal, puede servir código con acceso al mismo almacenamiento cifrado y pedir la clave maestra. ClaveLocal no puede demostrar su identidad al navegador. Si el puerto está ocupado, el lanzador avisa y falla antes de abrirlo. Las cabeceras COOP y CORP aíslan las respuestas frente a otros orígenes, pero no autentican al proceso que sirve ese puerto.

Un puerto aleatorio crearía otro origen con otro `localStorage`: la bóveda existente parecería perdida. El mismo límite se aplica al cambiar `CLAVELOCAL_PORT`. Usa la app de escritorio como modo principal en Windows.

## Portapapeles

En navegador se intenta limpiar a los 30 s y al volver a mostrar la página, solo si el digest del texto coincide. El temporizador conserva SHA-256, no retiene deliberadamente el texto original. Esto no garantiza borrado físico de strings del motor JavaScript. Los permisos, suspensión de temporizadores y cierre de la página pueden impedir la limpieza; se avisa cuando falla. La comparación y escritura de la API web no son atómicas respecto de otras aplicaciones: existe una ventana de carrera. Nunca se borra a ciegas ante un error de lectura.

En Windows `copy_secret` admite de 1 a 4096 unidades UTF-16, rechaza NUL y no devuelve ni permite leer secretos. Usa los bindings `windows-sys =0.61.2` y SHA-256 de `sha2 =0.10.9`, ya presentes en Cargo.lock; no se modifica la criptografía de la bóveda. La copia coloca antes del texto los tres formatos de exclusión documentados por [Microsoft](https://learn.microsoft.com/en-us/windows/win32/dataxchg/clipboard-formats#cloud-clipboard-and-clipboard-history-formats). Un único trabajador nativo conserva digest, número de secuencia y plazo, comprueba y vacía bajo el mismo `OpenClipboard`, con dos reintentos de un segundo si está ocupado. Una nueva copia reinicia el plazo. Se intenta limpiar también al cerrar o salir normalmente.

No protege frente a software que lea el contenido durante el plazo, historial previo, gestores de portapapeles que ignoren las exclusiones, bloqueo persistente de la API o terminación forzada del proceso. No se garantiza borrado físico de memoria nativa. Desde 0.4.0 se añade una prueba nativa optativa que solo se ejecuta explícitamente en el Windows aislado de CI: crea una ventana oculta con datos ficticios, comprueba copia Unicode y formatos de exclusión, invoca la limpieza usada al cerrar, conserva otro texto y espera la limpieza real del trabajador nativo. Las pruebas normales la omiten para no tocar el portapapeles del desarrollador. No comprueba una interfaz WebView2 completa, el historial visible ni la sincronización entre equipos; esos comportamientos requieren comprobación manual y no se certifican por compilar o pasar pruebas.

No se añaden capacidades genéricas: los comandos propios registrados ya están disponibles para el contenido local por defecto en [Tauri 2](https://v2.tauri.app/security/capabilities/). La nueva superficie se limita a copiar texto que ese contenido ya posee; no ofrece lectura, rutas, URLs de destino ni ejecución. No se configura acceso remoto.

## Política de bloqueo

`settings` es opcional y está dentro de la bóveda cifrada, con dos valores validados estrictamente: `idleMinutes` (1/5/15/30) y `hiddenSeconds` (0/15/60). Sin ese campo se aplican 5 minutos e inmediato; no se escribe una migración por su ausencia y no cambia el formato v1. La interfaz ofrece ajustes solo después de autenticar y los guarda con el mismo control de sesión, Web Lock y copia anterior que las entradas.

La gracia permite cambiar de app y pegar antes de volver, pero deja los secretos descifrados durante ese plazo. La actividad oculta no reinicia la inactividad, ni ocultar repetidamente extiende la gracia; volver cancela solo el plazo de ocultación. El primer plazo que vence bloquea. El bloqueo manual, `pagehide` y el cierre no usan gracia. Ocultar durante una autenticación pendiente la cancela inmediatamente. Si un guardado de ajustes termina con la ventana oculta se bloquea de inmediato, sin iniciar otra gracia. Los temporizadores web pueden demorarse si el motor o el equipo se suspende; no hay integración con el bloqueo/suspensión de Windows ni garantía de reloj en tiempo real.

Pruebas con las funciones originales de 0.3.2 congeladas confirman que su validador acepta `settings` y que crear/editar, favoritos, borrar, importar CSV y cambiar perfil lo conservan. Aquella versión ignora los ajustes y conserva su política fija. Esta comprobación usa controles simulados y no certifica un instalador antiguo ni futuras versiones. No se recomienda volver a una versión anterior; el actualizador no ofrece downgrades.

El instalador no tiene todavía firma de identidad de Windows. Los hashes de release detectan cambios respecto de esa publicación, pero no protegen frente al compromiso de la cuenta que publica. El actualizador de 0.3 usa el plugin oficial de Tauri para verificar firma y versión antes de ejecutar el instalador; se activa solo por una petición del usuario, con endpoint y clave pública fijos. La clave privada se custodia localmente, fuera de Git y de CI. Authenticode sigue pendiente: la firma del actualizador no sustituye la identidad del editor de Windows. Véase [UPDATES.md](UPDATES.md).

## Perfil local

Desde 0.3.1 el perfil canónico está dentro del cifrado. El nombre se replica en un cache visible solo para el saludo previo al desbloqueo, con información explícita al usuario. Ese dato puede ser leído o alterado por quien tenga acceso al almacenamiento local; no autentica, no cambia la derivación de clave y se corrige desde la bóveda después de un desbloqueo válido. Windows Hello y passkeys no están activos. Detalles en [LOCAL_PROFILE.md](LOCAL_PROFILE.md).

## Varios usuarios locales

Desde 0.7.0 cada usuario es una bóveda independiente: clave maestra, sal y clave derivada propias, y una sesión desbloqueada a la vez; al cambiar de usuario se bloquea la anterior. No existe ningún secreto compartido entre usuarios, de modo que conocer la clave de uno no ayuda a abrir otro.

Límites: los nombres de usuario se guardan en claro en `clavelocal.profiles.v1` y son visibles en este equipo antes de desbloquear. Quien tenga acceso al equipo puede eliminar la bóveda de un usuario, igual que borrando los datos del navegador; la confirmación escribiendo el nombre evita borrados accidentales, no protege contra un atacante local. Un índice manipulado no puede apuntar a claves ajenas porque la clave de almacenamiento se deriva del id. El aislamiento es entre bóvedas cifradas del mismo navegador o aplicación; no separa usuarios de Windows ni protege frente a malware con acceso a la sesión. Detalles en [LOCAL_PROFILE.md](LOCAL_PROFILE.md).

## CSV

Los CSV se procesan en memoria dentro del equipo. Se exige una bóveda abierta y se valida cada registro antes de cifrar el conjunto. Las filas se añaden; no sustituyen entradas existentes. La vista previa no muestra contraseñas. Se detectan duplicados exactos, se avisan las filas inválidas y el usuario confirma antes de persistir. Al cancelar o bloquear se eliminan referencias y controles de la importación. No se garantiza borrar físicamente la memoria del runtime; el archivo original sin cifrar permanece en su ubicación y debe gestionarlo el propietario. No se evalúan fórmulas ni HTML del CSV.

## Importación desde otros gestores

Además del CSV de navegadores se aceptan CSV de Bitwarden, KeePassXC y 1Password, y el JSON sin cifrar de Bitwarden. El origen se detecta por la estructura, nunca por el nombre del archivo, y todo pasa por la misma validación de esquema, límites (4 MiB, 5.000 entradas, longitudes por campo) y detección de duplicados que el CSV. El JSON se lee con `JSON.parse` y solo se consultan campos conocidos con comprobación de tipo; las claves del archivo no se usan como nombres de propiedad, no se fusionan objetos y se prueba que `__proto__` y `constructor` no alteran prototipos. Una anidación extrema termina en un resultado controlado. Solo se importan inicios de sesión; el resto de tipos se cuenta y se omite. Los códigos TOTP y los campos personalizados no se copian a la bóveda ni a las notas y se avisa de cuántas entradas los tenían. Los formatos de KeePassXC y 1Password se reconocen por cabeceras habituales y no se han contrastado con exportaciones reales; los de Bitwarden siguen el código de sus exportadores. El archivo original permanece en texto plano en el equipo y su borrado es responsabilidad del propietario; el JSON cifrado de Bitwarden, `.1pux` y KDBX no se admiten. Cada botón de importación indica el flujo correcto si se elige un archivo de otro tipo, para que una copia cifrada de ClaveLocal no se trate como exportación ajena ni al revés.

## Contribuciones

Las pruebas recorren los imports locales desde `app.js`, comparan la lista de módulos con el servidor local y ambos paquetes, y escanean esos módulos y el servidor en busca de patrones conocidos de ejecución dinámica o inserción de HTML. El recorrido reconoce imports literales según la convención del proyecto y el escaneo es textual. Ambos complementan la revisión de código.

Se tratan los PR como código no confiable. Los checks de PR no reciben credenciales de publicación. CODEOWNERS y las reglas de rama requieren revisión para contribuciones externas. El administrador mantiene capacidad de bypass; proteger su cuenta con 2FA/passkey y custodiar sus credenciales es una responsabilidad manual que este repositorio no puede verificar.

Dependabot, CodeQL, revisión de dependencias, fijación de acciones y protección contra secretos reducen riesgo pero no certifican ausencia de código malicioso. Los workflows se revisan como código de alta sensibilidad. GitHub Pages despliega solo desde `main`; la compilación de Windows solo sube artefactos, sin publicar releases. Las firmas futuras no deberán estar disponibles en workflows de PR.

## Verificación pendiente

Las pruebas de compatibilidad abren dos archivos cifrados fijos con datos ficticios del formato v1 publicado (310.000 y 600.000 iteraciones), rechazan un byte alterado y verifican la conservación del contenido al migrar. No se regeneran durante las pruebas y no constituyen una auditoría independiente.

Auditoría independiente, revisión específica de APIs nativas, firma de distribución, pruebas con usuarios en Windows y bloqueo integrado con eventos del sistema. No presentar 0.2 como producto auditado ni como único almacén de secretos críticos.

## GLib y la alerta de Dependabot #1

Dependabot detectó la alerta #1 de este repositorio: `glib` 0.18.5, severidad media, implementación no segura de `VariantStrIter`. La corrección indicada es 0.20.0. Llega mediante el stack GTK de Tauri en plataformas Unix; no se compila en el instalador Windows x86_64, que usa WebView2. Cargo.lock también enumera dependencias de otras plataformas, aunque no se incluyan en ese binario.

Se incorpora el arreglo original de los mantenedores en una copia local de GLib 0.18.5 mediante `[patch.crates-io]`. Solo cambian las dos líneas del argumento mutable de `VariantStrIter::impl_get`; se verifican los hashes de todos los archivos oficiales y se ejecuta una regresión optimizada en Linux. Se mantiene el número de versión original, las licencias y la procedencia. No se fuerza GLib 0.20 en el árbol GTK 0.18 ni se cambia a una versión alfa de Tauri.

La alerta no se descarta: Dependabot evalúa main y su estado se debe comprobar después de fusionar. Una copia local puede quedar fuera del seguimiento automático del registro, por lo que la prueba de procedencia y el mantenimiento del backport son obligatorios; no se interpreta la desaparición de un aviso como auditoría. No se distribuye una app Linux y este parche no valida todo su árbol ni habilita soporte Linux. Véase [GLIB_BACKPORT.md](../security/GLIB_BACKPORT.md).
