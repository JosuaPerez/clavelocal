# Política de firma de código

Estado: **sin firma de editor por ahora**. Los instaladores de ClaveLocal no llevan firma Authenticode y Windows puede mostrar un aviso de SmartScreen. La solicitud al programa gratuito de SignPath Foundation no fue aprobada todavía por falta de visibilidad pública del proyecto; se volverá a solicitar cuando tenga más adopción, y mientras tanto se evalúan otras opciones de firma. Cuando haya una firma válida se indicará aquí y en la página de descarga.

## Qué se firma

Solo el instalador de Windows de ClaveLocal (`ClaveLocal_<versión>_x64-setup.exe`) y los binarios que contiene, compilados a partir del código de este repositorio por el flujo de GitHub Actions `Windows`. No se firman binarios de terceros distintos de las bibliotecas del sistema ni código que no esté en este repositorio.

## Roles

El proyecto lo mantiene una sola persona, que desempeña los tres roles:

| Rol | Persona |
|---|---|
| Autor (committer de confianza) | Josua Perez, https://github.com/JosuaPerez |
| Revisor de cambios externos | Josua Perez |
| Aprobador de cada firma | Josua Perez |

Los cambios de terceros se aceptan solo mediante pull request revisado por el revisor. Las cuentas con permiso de escritura y las de firma usan autenticación en dos pasos.

## Proceso de publicación

1. Cada cambio llega a `main` mediante pull request con pruebas y análisis de seguridad en verde.
2. El flujo `Windows` compila el instalador a partir de `main`.
3. El aprobador revisa el resultado y aprueba manualmente cada solicitud de firma.
4. Se verifica la firma y la huella SHA-256, y se publica la versión con su archivo `SHA256SUMS.txt`.

## Privacidad

Consulta la [política de privacidad](PRIVACY.md). ClaveLocal no transmite datos del usuario; solo consulta GitHub cuando el usuario busca actualizaciones.

## Uso responsable

ClaveLocal es un gestor de contraseñas local de código abierto (licencia MIT). No contiene herramientas ofensivas, programas no deseados ni telemetría.
