# Task 6 report: renombrar sincronizado y eliminar usuario

## Hecho
- index.html: `<dialog id="deleteProfileDialog">` (clase `.confirm-dialog`, aria-labelledby/describedby, label para el campo, `#deleteProfileError` role=alert); `#deleteProfileButton` en el selector (pantalla de acceso, visible tambien con la boveda ilegible) y `#profileDeleteButton` en «Mi perfil» (ids distintos para no duplicar).
- app.js: `showDeleteProfileDialog`, `updateDeleteConfirm`, `confirmDeleteProfile`, `showDeleteButton`, `deleteProfileName`. Confirmar solo habilitado con coincidencia exacta del nombre. Mensaje recomienda exportar solo si el perfil esta abierto. Al confirmar: no corre si `busy`; si hay sesion, `lockVault()` primero (sube `session`); `busy=true` y `removeProfile` bajo Web Lock de `profileKeys(id).vault`; luego `selectProfile(primer restante | MAIN)` -> selector o «Crea tu perfil». Campo y error se limpian al cerrar. Error de almacenamiento se muestra en el dialogo.
- Renombrar: `syncProfileName` ya actualizaba el indice; solo anadi rechazo de nombres duplicados en `saveProfile` (antes el rename del indice fallaba en silencio y divergia de la boveda).
- styles.css: `.danger-text` y estilos del campo en el dialogo.

## TDD
- RED: 6 tests nuevos en e2e/profiles.spec.mjs, 6 failed antes de implementar (los de eliminar por falta de botones; duplicado de nombre por falta de validacion). El de renombrar basico pasaria ya con el codigo previo (syncProfileName ya cubria el selector); se mantiene como regresion.
- GREEN: 6 passed.

## Suite completa
- `npm test`: 111 pass, 0 fail.
- `npm run test:e2e` (tras build): 78 passed, 1 failed: first-steps.spec.mjs:69 «la demo no muestra primeros pasos» (no es el health.spec:74 conocido). Pasa en solitario (rerun 1/1). Tocaba la demo en el servidor 4174, sin relacion con este cambio; parece flaky.

## Notas de autoevaluacion
- Eliminar siempre actua sobre el usuario activo/seleccionado (lo unico que la UI permite).
- No se tocan claves de otros perfiles (test compara localStorage byte a byte).
- Otras pestanas reciben el evento storage y se bloquean (comportamiento existente).
