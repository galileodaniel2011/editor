# Planilla · Finca Orgánica Las Gemelas

App web instalable (PWA) para la planilla semanal, préstamos, aguinaldo y vacaciones.
Publicada en Netlify: los datos se guardan en el servidor (Netlify Blobs) y cada persona entra con su nombre y un PIN de 4 números.

## Partes
- `public/`: la app (un solo `index.html`), el manifiesto, el service worker (funciona sin señal) y los íconos.
- `netlify/functions/api.mts`: el servidor. Entrar con PIN, guardar cambios y manejar usuarios.
- `netlify/shared/operaciones.js`: las reglas para cambiar datos. Las usan la app y el servidor.
- `netlify/datos/semilla.json`: datos iniciales sacados del Excel. **No está en GitHub** porque tiene datos personales.
- `tools/importar_excel.py`: genera `semilla.json` desde el Excel.

## Roles
- **Administrador**: ve y cambia todo, y crea usuarios.
- **Encargado**: solo la planilla y la lista de trabajadores.

## Variables de entorno en Netlify (solo funciones)
- `SESSION_SECRET`: clave larga y aleatoria para firmar sesiones.
- `CODIGO_INSTALACION`: código que pide la app la primera vez, para crear al administrador.

## Seguridad
- Los PIN se guardan cifrados (scrypt). Tras 5 intentos malos, el usuario queda bloqueado 15 minutos.
- El servidor revisa los permisos de cada cambio, no solo la app.
- Cambiar el PIN o quitar a un usuario cierra sus sesiones abiertas.

Las reglas legales (salario mínimo, jornada, recargo de horas extra) están al inicio de `public/index.html`, en `REGLAS`. Revisarlas cada enero.
