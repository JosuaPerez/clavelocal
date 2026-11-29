# Política de privacidad de ClaveLocal

Última actualización: 2026-11-29.

ClaveLocal es una aplicación local. **No recopila, transmite ni almacena datos personales en servidores del proyecto.** No hay cuentas, analítica, telemetría, anuncios ni rastreadores.

## Qué datos se guardan y dónde

- Tu bóveda (entradas, perfil y ajustes) se cifra en tu equipo con AES-256-GCM y una clave derivada de tu clave maestra (PBKDF2-SHA-256, 600.000 iteraciones). Se guarda en el almacenamiento local del navegador o de la aplicación de escritorio, bajo tu usuario de Windows.
- Tu clave maestra no se guarda ni se envía a ningún sitio. Si la olvidas, no podemos recuperarla.
- Las copias que exportas son archivos cifrados que tú guardas donde decidas.

## Conexiones de red

- La bóveda y el generador funcionan sin conexión.
- Solo cuando pulsas **Buscar actualizaciones** en la aplicación de escritorio, ClaveLocal consulta el archivo público de versiones en GitHub Pages y, si aceptas instalar, descarga el instalador desde GitHub Releases. Esas peticiones las atiende GitHub y pueden quedar en sus registros según su propia política: https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement
- No se envía contenido de tu bóveda en ninguna petición.

## Sitio web y demo

La página y la demo pública se alojan en GitHub Pages. No usan cookies propias ni analítica y la demo solo contiene datos ficticios.

## Contacto

Dudas o reportes de seguridad: https://github.com/JosuaPerez/clavelocal/security/policy
