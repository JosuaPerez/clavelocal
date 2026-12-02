# Anuncios de lanzamiento

## LinkedIn

Hoy doy el primer paso con **ClaveLocal** 🔐

Es un generador y guardador de contraseñas para PC que funciona con una idea muy clara: tus credenciales deben permanecer bajo tu control.

La primera versión incluye:

• bóveda local cifrada con AES-256-GCM;
• generación criptográficamente segura;
• categorías, búsqueda y favoritos;
• bloqueo automático y copias cifradas;
• cero cuentas, telemetría o servicios en la nube.

Además, decidí publicarlo como código abierto para que podamos revisarlo, mejorarlo y evolucionarlo en comunidad. Esta es una versión inicial y todavía no cuenta con una auditoría independiente, así que el siguiente objetivo es fortalecer las pruebas y el modelo de amenazas.

Si te interesan la ciberseguridad, la privacidad o el desarrollo de productos abiertos, tus ideas y contribuciones serán bienvenidas.

Repositorio: https://github.com/JosuaPerez/clavelocal

#OpenSource #Cybersecurity #Privacy #PasswordManager #WebCrypto #SoftwareDevelopment

## CyberPulse / Instagram

🔐 **NUEVO PROYECTO OPEN SOURCE: CLAVELOCAL**

¿Y si tu gestor de contraseñas pudiera funcionar sin cuentas, sin nube y sin enviar tus datos a terceros?

ClaveLocal es una bóveda de contraseñas local para PC. Su primera versión cifra la información con AES-256-GCM, genera claves con el motor criptográfico del navegador y bloquea la bóveda automáticamente cuando no está en uso.

✅ Local primero
✅ Sin telemetría
✅ Código abierto
✅ Copias cifradas
✅ Diseñado para evolucionar en comunidad

⚠️ Es una versión temprana y todavía no ha sido auditada de forma independiente. Para secretos críticos, utiliza un gestor con auditorías públicas y trayectoria comprobada.

El código, la hoja de ruta y las formas de contribuir están en:
github.com/JosuaPerez/clavelocal

¿Qué función te gustaría ver en la próxima versión?

#CyberPulse #ClaveLocal #Ciberseguridad #PrivacidadDigital #OpenSource #PasswordSecurity #SeguridadInformática

## Convocatoria a contribuir (0.8)

### LinkedIn

¿Te interesa la ciberseguridad y quieres contribuir a un proyecto de código abierto real? Busco personas que me ayuden con **ClaveLocal** 🔐

ClaveLocal es un gestor de contraseñas **local**, en español y sin cuentas: la bóveda se cifra en tu equipo (AES-256-GCM con Web Crypto) y no sale de él. No hay servidor, nube ni telemetría.

Lo que ya existe:

• App de escritorio para Windows (Tauri 2) con actualizaciones firmadas
• Varios usuarios en el mismo equipo, cada uno con su bóveda
• Generador de contraseñas y de frases con lista propia en español
• Importación desde Bitwarden, KeePassXC, 1Password y Chrome
• Salud de la bóveda: claves repetidas, débiles o antiguas
• Más de 200 pruebas automáticas, *fuzzing* y análisis CodeQL

Lo que viene en 0.8: una **clave de recuperación** para no perder la bóveda si olvidas la clave maestra, con un formato de cifrado nuevo y documentado.

Dónde puedes ayudar, aunque sea tu primera contribución:

🔍 Revisar el diseño criptográfico de la clave de recuperación (ADR 0003)
📥 Probar la importación con exportaciones reales de KeePassXC o 1Password (con datos ficticios)
♿ Revisar la accesibilidad con lector de pantalla y teclado
🐧 Probar o empaquetar la app para Linux y macOS
🧪 Proponer más pruebas o casos de *fuzzing*

Soy transparente: es un proyecto educativo que todavía no tiene una auditoría independiente. Precisamente por eso, cada par de ojos que lo revise lo hace mejor.

Todo el código, el modelo de amenazas y la guía para contribuir están aquí:
https://github.com/JosuaPerez/clavelocal

Si conoces a alguien a quien le pueda interesar, compártelo 🙌

#OpenSource #Ciberseguridad #Privacidad #GestorDeContraseñas #Tauri #JavaScript #Rust #PrimeraContribución

### Reddit, foros y comunidades técnicas

**ClaveLocal: gestor de contraseñas local y de código abierto en español; busco revisión y contribuciones**

Hola. Mantengo ClaveLocal, un gestor de contraseñas *local-first*: sin cuentas, sin servidor y sin telemetría. Busco gente que quiera revisarlo o contribuir.

**Cómo funciona**
- Bóveda cifrada con AES-256-GCM vía Web Crypto; clave derivada con PBKDF2-SHA256 (600.000 iteraciones).
- App de escritorio Windows con Tauri 2. JavaScript sin frameworks en la interfaz y Rust solo para el portapapeles y el actualizador. Actualizaciones firmadas con Minisign.
- En 0.8 llega una clave de recuperación con un formato nuevo (`v2`): una clave de datos aleatoria envuelta por la clave maestra (PBKDF2) y por la clave de recuperación (160 bits, HKDF). El diseño está en un ADR público.

**Qué hay ya**
- Más de 200 pruebas (unitarias y de extremo a extremo), *fuzzing* con semilla de los importadores y del formato cifrado, y CodeQL.
- Un modelo de amenazas detallado, ADRs, una auditoría interna y un documento de alcance para auditores.

**Dónde me vendría bien ayuda**
1. **Revisión del formato `v2`**: validación del sobre, separación de AAD, falta de compromiso de clave en GCM. El documento de alcance lo resume.
2. **Importadores**: verificar las cabeceras de KeePassXC y 1Password con exportaciones reales (con datos ficticios, claro).
3. **Accesibilidad**: lector de pantalla, navegación por teclado y contraste.
4. **Linux y macOS**: hoy la app solo se distribuye para Windows.
5. Ideas para un almacenamiento nativo más robusto (ADR 0001) o para usar Argon2id (ADR 0002).

No está auditado de forma independiente y lo digo en el README. No lo recomiendo para secretos críticos hasta que lo esté. Las críticas son bienvenidas; las vulnerabilidades, por el canal de SECURITY.md.

Repositorio: https://github.com/JosuaPerez/clavelocal

### Mastodon / X / Bluesky

🔐 ClaveLocal: gestor de contraseñas local, en español y de código abierto. Sin cuentas, sin nube, sin telemetría.

Busco gente que revise la criptografía, pruebe los importadores, mejore la accesibilidad o lo lleve a Linux/macOS. ¡También primeras contribuciones!

https://github.com/JosuaPerez/clavelocal

#OpenSource #Privacidad #Ciberseguridad
