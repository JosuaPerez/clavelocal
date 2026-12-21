# Hoja de ruta de ClaveLocal

La hoja de ruta es orientativa. Las decisiones se discuten en issues públicos y, cuando cambian el formato o la seguridad, en un [ADR](adr/).

## Hecho

- **0.1–0.2 · Base y confianza:** bóveda cifrada con AES-256-GCM y PBKDF2, generador, demo pública, primer instalador de Windows, pruebas de cifrado y migración, copia anterior.
- **0.3–0.4 · Escritorio:** app Tauri con actualizaciones firmadas, cambio de clave maestra, bloqueo configurable, limpieza del portapapeles, recuperación ante fallos de guardado.
- **0.5–0.6 · Uso diario:** recordatorio de copia, salud de la bóveda, generador de frases en español, importación desde Bitwarden, KeePassXC, 1Password y Chrome, interfaz renovada con tema claro y oscuro.
- **0.7 · Varios usuarios** en el mismo equipo, cada uno con su bóveda.

- **0.8 · Clave de recuperación** con el formato `v2` ([ADR 0003](adr/0003-perfiles-y-clave-de-recuperacion.md)), auditoría interna y [alcance para auditores](security/ALCANCE-AUDITORIA.md).

## Pendiente de 0.8

- **Revisión de seguridad independiente** del formato `v2` ([#73](https://github.com/JosuaPerez/clavelocal/issues/73)). La 0.8.0 se publicó como experimental sin ella; si la revisión encuentra problemas, se corregirán en una 0.8.x.

## Siguiente

- **Copia automática cifrada** en una carpeta elegida por la persona, sin restaurarse nunca sola ([ADR 0004](adr/0004-copia-automatica-en-carpeta.md)).
- **Verificar los importadores** con exportaciones reales ([#69](https://github.com/JosuaPerez/clavelocal/issues/69), [#70](https://github.com/JosuaPerez/clavelocal/issues/70)).
- **Accesibilidad** revisada con lector de pantalla ([#71](https://github.com/JosuaPerez/clavelocal/issues/71)).
- **Almacenamiento nativo** fuera de WebView2 ([ADR 0001](adr/0001-almacenamiento-nativo.md)), tras completar sus pruebas de cortes de luz y permisos.
- **Argon2id** como alternativa a PBKDF2 ([ADR 0002](adr/0002-argon2id-y-archivo-de-clave.md)).
- **Firma de editor** del instalador de Windows ([política](CODE_SIGNING_POLICY.md)).

## Más adelante

- **Linux y macOS** como app de escritorio ([#72](https://github.com/JosuaPerez/clavelocal/issues/72) es el primer paso).
- **Android** con Tauri y autocompletado del sistema.
- **Sincronización** cifrada de extremo a extremo, solo si se puede mantener el principio local primero (por ejemplo, un archivo cifrado en la nube del propio usuario).
- **Auditoría de seguridad independiente.**
