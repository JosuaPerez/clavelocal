# Historial de cambios

Todos los cambios importantes se documentarán aquí siguiendo un esquema inspirado en Keep a Changelog.

## [Sin publicar]

## [0.8.0] - 2026-12-02

Se publica como versión experimental con la revisión de seguridad independiente del formato `v2` todavía pendiente ([#73](https://github.com/JosuaPerez/clavelocal/issues/73)); ver la decisión en el ADR 0003.

- Proyecto: la app web pasa a `src/` (`src/core/` para la lógica sin interfaz y `src/ui/` para las pantallas, sin el prefijo `ui-`). En la raíz quedan la configuración, `server.mjs` y los documentos estándar. Nueva prueba que comprueba que cada nombre importado entre módulos de la app existe en el módulo de origen. README reescrito para quien llega por primera vez (qué es, estado, mapa de carpetas, cómo contribuir), guía de importación en `docs/IMPORTAR.md` y hoja de ruta actualizada.
- Seguridad: auditoría interna previa a 0.8.0 ([informe](docs/security/AUDITORIA-INTERNA-2026-12.md)) y documento de [alcance para una auditoría externa](docs/security/ALCANCE-AUDITORIA.md). Sin problemas de gravedad alta o media; se corrigen dos de gravedad baja: la hoja de impresión de la clave de recuperación se mantiene hasta que termina la impresión (`afterprint`), y si falla el guardado al activar la recuperación no queda una copia «en formato anterior» huérfana. Nuevas pruebas de *fuzzing* con semilla para CSV, JSON de Bitwarden, sobres `v1` y `v2` y la clave de recuperación.
- Clave de recuperación, tercera parte: «Olvidé mi clave» en la pantalla de acceso, visible solo si la bóveda del usuario elegido tiene clave de recuperación. Tras comprobar la clave (un error de tecleo se distingue; una clave que no abre da siempre el mismo mensaje) obliga a elegir una clave maestra nueva antes de abrir. Al guardarla se rota la clave de datos y la clave de recuperación usada deja de servir; después se muestra el aviso de copias anteriores y se ofrece generar otra.
- Clave de recuperación, segunda parte: nuevo apartado «Clave de recuperación» en Seguridad. Tras verificar la clave maestra genera la clave, la muestra una sola vez (con opción de copiar o imprimir solo esa hoja) y la activa cuando se reescriben dos de sus grupos. Permite generar otra (la anterior deja de servir) o desactivarla. Al activarla por primera vez se conserva la bóveda `v1` en una ranura que no se rota, que se puede descargar o eliminar y se borra a los 90 días. Exportar una bóveda `v2` avisa de que solo 0.8.0 o posterior puede abrirla.
- Clave de recuperación, primera parte (ADR 0003, entrega 2): formato de bóveda `clavelocal-v2`, en el que una clave de datos aleatoria cifra la bóveda y queda protegida por una envoltura de la clave maestra y, opcionalmente, otra de la clave de recuperación (160 bits en base32 con carácter de verificación, derivada con HKDF). La app abre y guarda bóvedas `v2`, cambia su clave maestra reenvolviendo solo la clave de datos y restaura copias `v2` tal cual, avisando de si traen o quitan una clave de recuperación. Todavía no hay pantalla para activarla; las bóvedas siguen siendo `v1` hasta entonces.
- Interno: `app.js` se divide en módulos `ui-*.mjs` por pantalla o función (acceso, sesión, perfil, seguridad, salud, entradas, generador, copias, primeros pasos, importación, actualizador y diálogos). El estado compartido vive en `ui-context.mjs` y `app.js` solo conecta los controles y abre el último usuario. Sin cambios visibles: las mismas pruebas unitarias y e2e pasan sin modificarlas.

## [0.7.0] - 2026-11-30

- Varios usuarios en el mismo equipo: cada uno con su bóveda, su clave maestra y su sesión. La pantalla de acceso tiene un selector, con «Añadir usuario» y «Cambiar de usuario».
- Desde «Mi perfil» se puede renombrar el usuario y eliminarlo escribiendo su nombre para confirmar; también se puede eliminar sin desbloquearlo. Al eliminar el último se vuelve al primer acceso.
- Copias, restauración, recordatorio de exportación y primeros pasos actúan sobre el usuario activo.
- La lista de usuarios se completa siempre con las bóvedas guardadas: si se daña, se pierde un cambio entre pestañas o falta un usuario (por ejemplo, tras volver a 0.6.x), las bóvedas que no aparecen se añaden de nuevo (hasta 10). El usuario original recupera su nombre cacheado si lo hay; los demás aparecen con un nombre provisional («Perfil N»).
- La bóveda actual se abre sin migración como primer usuario. El formato `clavelocal-v1` y el cifrado no cambian. La clave de recuperación llegará en 0.8.0.

## [0.6.3] - 2026-11-28

- Favoritas: el corazón se rellena, la fila se destaca, el botón indica su estado (`aria-pressed`) y un aviso confirma «añadida/quitada de favoritas».
- Eliminar una contraseña, eliminar la copia anterior y reemplazar la bóveda al importar usan un diálogo propio, con acción destructiva en rojo y «Cancelar» enfocado, en lugar del cuadro del sistema.
- Los textos de ayuda de los diálogos (Ajustes de bloqueo, Ayuda) se alinean a la izquierda.

## [0.6.2] - 2026-11-28

- Salud de la bóveda rediseñada: resumen con barra de progreso, pestañas (repetidas, cortas o predecibles, sin editar), grupos repetidos como etiquetas con «Ver más», cabecera y botón Cerrar siempre visibles y un único scroll interno.
- Escritorio: la ventana se aprovecha por completo y solo se desplaza la lista de contraseñas; el menú lateral es más compacto y no muestra barra de scroll.
- Los avisos de copia y de primeros pasos ocupan menos alto para dejar la lista a la vista.

## [0.6.1] - 2026-11-27

- Interfaz renovada («caja fuerte»): paleta de grafito y latón con tema claro y oscuro automático, mayor contraste y tamaño mínimo de texto, etiquetas en minúscula sin adornos, titular de acceso sin cursiva de color y beneficios sin numeración. Se oculta el segundo icono de ojo que WebView2 añadía a los campos de clave.
- Estructura: la app usa todo el ancho de la ventana, el menú lateral queda fijo con scroll propio y la lista muestra diez entradas por página en lugar de cinco, con filas más compactas.
- Accesibilidad: foco visible global y respeto de `prefers-reduced-motion`.
- La app muestra su versión su versión en Ayuda y en la ventana de actualizaciones (`version.mjs`), con una prueba que falla si no coincide con `package.json`, `tauri.conf.json` y `Cargo.toml`.

## [0.6.0] - 2026-11-24

- Móvil: las categorías y favoritas vuelven a estar disponibles (antes se ocultaban por debajo de 900 px) como una fila deslizable, y las acciones de seguridad, copias y cuenta pasan a un menú plegable. Se corrige un desborde que ensanchaba la página y cortaba las filas de la lista, el formulario de crear la bóveda pasa antes que los beneficios, y los primeros pasos colocan su botón bajo el texto.
- Crear la bóveda: botón «Sugerir una frase segura» (6 palabras al azar, unos 66 bits) que rellena la clave maestra y su confirmación, la muestra completa para anotarla y exige confirmar que se anotó antes de continuar. Editar la clave a mano retira la sugerencia. La frase solo vive en el formulario y se borra al terminar. La tarjeta se compacta en pantallas bajas para que el botón de crear quepa sin desplazarse.
- Interfaz: la barra lateral agrupa las acciones del pie en Seguridad, Copias y datos y Cuenta, con iconos, mayor tamaño y más contraste. Nueva lista de primeros pasos (guardar una contraseña, revisar el bloqueo, abrir la salud de la bóveda) que se puede ocultar y desaparece al completarse. Solo guarda tres marcas locales sin contenido de la bóveda y no aparece en la demo.
- ADR 0002 (solo documento): opciones para Argon2id y para un archivo de clave opcional, con compatibilidad, migración, recuperación y condiciones en las que no se implementaría. No cambia el formato ni el código.
- Importación desde otros gestores: CSV de Bitwarden, KeePassXC y 1Password y JSON sin cifrar de Bitwarden, con origen detectado por estructura, favoritos, categoría desde la carpeta o el grupo, varias URL, entradas no válidas por fila y aviso de las que tenían TOTP o campos personalizados que no se importan. Tarjetas, identidades y notas seguras se omiten y se cuentan; el JSON cifrado se rechaza. Cada botón de importación indica el flujo correcto si se elige el archivo equivocado. Formatos de KeePassXC y 1Password pendientes de verificar con exportaciones reales.
- Generador de frases de 4 a 10 palabras con lista propia de 2.048 palabras en español, muestreo uniforme sin sesgo, separador y opciones, y estimación exacta en bits para frases generadas de forma uniforme. La lista se verifica por hash en las pruebas.
- Salud de la bóveda: vista local de solo lectura con claves cortas o predecibles, contraseñas repetidas y entradas sin editar desde hace más de 365 días. Sin red ni almacenamiento, sin mostrar contraseñas, y se limpia al bloquear.
- La comprobación de claves maestras ya no deja pasar una base común con una cola numérica larga (por ejemplo `password12345678`). Se recortan hasta 24 dígitos, signos o símbolos en cada borde antes de compararla con la lista, con pruebas de corpus y de tiempo acotado.
- Dependencias: Tauri 2.12.7, tauri-build 2.7.6 y `@tauri-apps/cli` 2.12.6 (correcciones de empaquetado NSIS/MSI y dependencias del CLI), y `actions/dependency-review-action` 5.0.1.

## [0.5.0] - 2026-11-11

- Ventana de actualizaciones más compacta, con confirmación de copia solo al instalar y opción de volver a buscar tras un error.
- Cinco contraseñas por página, con los controles de navegación al final de la lista.

- Recordatorio de copia cifrada tras 30 días sin solicitar una descarga de la bóveda actual.
- ADR de almacenamiento de escritorio con alternativas, propuesta de migración y plan de pruebas, pendiente de decisión del propietario.
- Cambio de clave maestra con salt nuevo, verificación de escritura y opciones para exportar la bóveda actual o eliminar explícitamente la copia local anterior.
- Comprobación de claves maestras al crear una bóveda y etiquetas cualitativas para las contraseñas de entradas.
- El servidor local avisa si su puerto está ocupado y falla antes de abrir el navegador; añade cabeceras COOP y CORP.
- Pruebas de consistencia entre los módulos de la app, el servidor y el empaquetado; escaneo ampliado a módulos transitivos.

## [0.4.0] - 2026-11-10

- Versión experimental con las mejoras integradas de seguridad, recuperación y bloqueo.
- Prueba nativa de copia, formatos de exclusión, conservación de otro texto y limpieza temporizada en el Windows aislado de CI, con datos ficticios.
- La limpieza nativa compara el número de secuencia confirmado tras cerrar la escritura del portapapeles; el valor anterior podía impedir limpiar la copia.

- Ajustes cifrados de bloqueo: inactividad de 1/5/15/30 minutos y bloqueo al ocultar inmediato o con 15/60 segundos de espera. Se mantienen los valores predeterminados de 5 minutos e inmediato.
- Las bóvedas sin ajustes se abren sin migración adicional. Las funciones publicadas de 0.3.2 aceptan y conservan el campo al guardar, pero ignoran sus opciones y aplican su bloqueo fijo (probado con funciones congeladas de esa versión, no con un instalador antiguo).

- Limpieza de portapapeles que no se cancela al bloquear; navegador con reintento al volver y aviso si no tiene permiso.
- Comando nativo de copia en Windows con exclusión de historial/sincronización, temporizador independiente de la UI, comparación bajo bloqueo del portapapeles e intento de limpieza al cerrar.

- Apertura sin volver a cifrar ni rotar la copia anterior cuando no se requiere migración. Una migración que no se puede guardar permite abrir con los parámetros originales y muestra un aviso.
- Recuperación de la copia anterior si falla la escritura principal; aviso explícito si también falla esa recuperación.

- Vectores fijos de compatibilidad del formato v1, con 310.000 y 600.000 iteraciones, rechazo de alteraciones y conservación del contenido al migrar.
- Backport verificable de la corrección original de GLib para GHSA-wrw7-89jp-8q8g, conservando compatibilidad con GTK/Tauri 2. Prueba Linux del iterador con optimizaciones y comprobación de procedencia de los archivos vendorizados.
- Un cierre tardío del diálogo CSV ya no vacía una importación reabierta; regresión reproducible añadida durante la validación.

## [0.3.2] - 2026-11-09

- Paginación de 10 entradas en Todas, Favoritas, categorías y resultados de búsqueda.
- Controles Anterior/Siguiente y contador de página al principio y al final de la lista.
- Búsqueda sobre toda la categoría seleccionada, reinicio a la primera página al filtrar y ajuste automático al eliminar la última entrada de una página.
- Acceso simplificado: demo discreta y centrada; recuperación y copia anterior trasladadas a Ayuda.
- Pruebas de navegación con 500 entradas ficticias y recuperación desde la pantalla bloqueada mediante Ayuda.

## [0.3.1] - 2026-11-09

- Creación de perfil local con usuario y clave maestra; bienvenida personalizada al volver a abrir la app.
- Edición del nombre desde Mi perfil y migración de bóvedas antiguas después de autenticarlas.
- Perfil canónico cifrado, cache visible limitado al nombre y conservación del perfil al importar CSV o restaurar copias.
- Pruebas de reapertura, cache alterado, contraseña incorrecta, renombrado y restauración del perfil.
- Diseño documentado para Windows Hello/passkeys como funcionalidad futura, sin habilitarla ni guardar la clave maestra.

## [0.3.0] - 2026-11-09

- Importación local de CSV de Chrome/Brave, con mapeo de columnas, resumen previo, detección de duplicados exactos y guardado cifrado sin reemplazar entradas.
- Separación visible entre importar CSV y restaurar copias JSON; herramientas accesibles en ventanas estrechas.
- Botón de actualización de escritorio con confirmación, firma del archivo vinculada a su versión y rechazo de versiones anteriores.
- Clave privada de actualización fuera del repositorio y de los workflows de PR; preparación manual desde artefactos verificados de main.
- Icono explícito del instalador e integración preparada para un certificado Authenticode válido, todavía no disponible.
- Pruebas de CSV, interfaz del actualizador y verificación de firmas con casos negativos.

## [0.2.0] - 2026-11-09

- Demo pública de lectura con datos ficticios y página de descarga.
- Empaquetado experimental para Windows con Tauri; sin Node.js para el usuario final.
- PBKDF2-SHA256 de 600.000 iteraciones y migración autenticada de bóvedas 0.1.
- Validación de importaciones antes del reemplazo, copia cifrada anterior y restauración desde la pantalla bloqueada.
- Guardado con control de concurrencia, detección de corrupción y gestión de fallos de almacenamiento.
- Limpieza de campos y listas al bloquear; bloqueo al ocultar el documento.
- Mensaje preciso sobre limitaciones del portapapeles y estimación de contraseñas.
- Pruebas de criptografía, persistencia y flujos de navegador.
- CODEOWNERS, plantillas de PR/feedback, Dependabot, CodeQL y revisión de dependencias.
- Modelo de amenazas y separación entre compilación, demo y publicación de releases.

## [0.1.0] - 2026-11-09

### Añadido

- Generador criptográficamente seguro con opciones de longitud y tipos de caracteres.
- Bóveda AES-256-GCM protegida por clave maestra.
- Organización por categorías, favoritos y búsqueda.
- Exportación e importación cifradas.
- Bloqueo automático y limpieza del portapapeles.
- Aplicación local sin cuentas, telemetría ni dependencias de producción.
