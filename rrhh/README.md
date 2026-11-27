# RRHH · Finca Orgánica Las Gemelas

Primer módulo de la app de la finca: **planilla semanal, préstamos, aguinaldo y vacaciones**.

## Cómo usarla
1. Descargue esta carpeta `rrhh/` (con `index.html` y `datos.js`).
2. Abra `index.html` con doble clic (Chrome, Edge o el navegador del celular).
3. Ya trae cargadas las 48 semanas del Excel (26 dic 2025 al 26 nov 2026).

Los cambios se guardan en ese navegador. Use **Respaldo → Descargar respaldo** cada semana.

## Pestañas
- **Resumen**: totales y alertas (errores del Excel, horas extra, salario mínimo).
- **Planilla semanal**: horas de viernes a jueves, tarifa, rebajo de préstamo y monto a pagar. "+ Nueva semana" copia la lista de personas.
- **Colaboradores**: semanas, días, horas y lo pagado a cada uno.
- **Préstamos y adelantos**: registrar préstamos, adelantos y abonos; ver saldos. Arranca con el último "debe X" anotado en el Excel.
- **Aguinaldo**: lo ganado del 1 dic al 30 nov ÷ 12.
- **Vacaciones**: días ganados (12 por cada 50 semanas, proporcional) y su valor.

## Volver a importar el Excel
```
python3 tools/importar_excel.py Pagos_Planilla.xlsx datos.js
```
(necesita `pip install openpyxl`)

Las reglas (salario mínimo, jornada, recargo de horas extra) están al inicio de `index.html`, en `REGLAS`. Revisarlas cada enero.
Los montos son orientativos: confirmarlos con un contador o con el MTSS antes de pagar.
