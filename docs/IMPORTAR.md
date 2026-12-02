# Importar desde otros gestores

1. Crea o abre tu bóveda y pulsa **Importar desde otro gestor**.
2. Selecciona el archivo exportado por tu gestor. Se reconoce por su estructura, no por el nombre:
   - **Bitwarden:** CSV y JSON **sin cifrar**. Un JSON cifrado se rechaza.
   - **KeePassXC y 1Password:** CSV. Sus cabeceras se reconocen por las columnas habituales y **están pendientes de verificar con exportaciones reales** ([#69](https://github.com/JosuaPerez/clavelocal/issues/69), [#70](https://github.com/JosuaPerez/clavelocal/issues/70)). Si algo no se interpreta bien, puedes ajustar el mapeo de columnas.
   - **Chrome, Brave u otro CSV:** columnas `name`, `url`, `username`, `password` y `note` o `notes`.
3. Revisa el origen detectado y el número de entradas nuevas, duplicados exactos, no válidas y omitidas, y confirma. Comprueba después tus entradas y exporta una copia cifrada.

## Qué se importa y qué no

- Solo se importan **inicios de sesión**. Tarjetas, identidades y notas seguras se cuentan y se omiten.
- La carpeta o el grupo se usa como categoría solo si coincide con una de las cinco de ClaveLocal; si no, la entrada queda en Personal. Los favoritos de Bitwarden se conservan.
- **Los códigos TOTP y los campos personalizados no se importan.** La app avisa de cuántas entradas los tenían: no borres tu gestor de origen hasta haberlos migrado.
- No se admiten `.1pux`, KDBX ni JSON cifrado.

## Límites y privacidad

- El archivo se procesa en este equipo, sin enviarlo a ningún servidor.
- El original sigue conteniendo contraseñas **sin cifrar**. La app no lo borra ni lo modifica: elimínalo tú de forma segura cuando hayas comprobado la migración.
- CSV en UTF-8 con comas, punto y coma o tabuladores; como máximo 4 MiB y 5.000 entradas. Los valores demasiado largos se marcan como no válidos, sin recortarlos.
- **Restaurar copia** es otro flujo: reemplaza la bóveda completa con una copia cifrada de ClaveLocal tras verificarla. Si eliges el archivo en el botón equivocado, la app te dice cuál usar.
