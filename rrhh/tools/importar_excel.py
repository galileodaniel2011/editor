"""Convierte el Excel de planillas semanales (una hoja por semana) en los datos iniciales del servidor.
Uso: python3 tools/importar_excel.py Pagos_Planilla.xlsx netlify/datos/semilla.json
Ese archivo tiene datos personales: no se sube a GitHub (está en .gitignore).
Solo se usa la primera vez que se instala la app.
"""
import sys, re, json, datetime as dt
import openpyxl

DIAS = "BCDEFGH"
INICIO = dt.date(2025, 12, 26)  # viernes, semana 1
# Nombres distintos que son la misma persona (confirmado por la finca)
ALIAS = {"Daniel operador": "Daniel G"}

def num(v):
    try: return float(v)
    except (TypeError, ValueError): return 0.0

def tarifa(v):
    """Lee la columna SALARIO: '=1500*I8', '=I11*1500' o un monto fijo."""
    if isinstance(v, (int, float)): return ("fijo", float(v))
    if isinstance(v, str):
        m = re.search(r"(\d{3,6}(?:\.\d+)?)", v)
        if m and "I" in v: return ("hora", float(m.group(1)))
    return (None, 0.0)

def deuda(nota):
    if not isinstance(nota, str): return None
    t = nota.lower().replace(".", "")
    m = re.search(r"debe\s*(\d[\d ]*)\s*(mil)?", t)
    if not m: return None
    n = float(m.group(1).replace(" ", ""))
    return n * 1000 if m.group(2) else n

def main(src, dst):
    wb = openpyxl.load_workbook(src)
    semanas, nombres = [], {}
    for i, ws in enumerate(wb.worksheets, start=1):
        ini = INICIO + dt.timedelta(days=7 * (i - 1))
        filas = []
        for r in range(1, ws.max_row + 1):
            nombre = ws[f"A{r}"].value
            if not isinstance(nombre, str): continue
            nombre = nombre.strip()
            nombre = ALIAS.get(nombre, nombre)
            if not nombre or nombre.upper().startswith(("COLABORADOR", "HORAS", "TOTAL", "PLANILLA", "PROYECTO", "DESGLOCE")):
                continue
            formula_total = ws[f"I{r}"].value
            if not (isinstance(formula_total, str) and formula_total.startswith("=B")):
                continue
            horas = [num(ws[f"{c}{r}"].value) for c in DIAS]
            tipo, monto = tarifa(ws[f"J{r}"].value)
            nota = ws[f"K{r}"].value
            nota = nota.strip() if isinstance(nota, str) else ""
            filas.append({"nombre": nombre, "horas": horas, "tipo": tipo, "tarifa": monto,
                          "nota": nota, "deuda": deuda(nota)})
            nombres.setdefault(nombre, 0); nombres[nombre] += 1
        semanas.append({"numero": i, "inicio": ini.isoformat(),
                        "fin": (ini + dt.timedelta(days=6)).isoformat(),
                        "titulo": ws["A2"].value or ws["A1"].value, "filas": filas})
    # Saldo de préstamos: el último "debe X" anotado para cada persona
    ultimo = {}
    for se in semanas:
        for f in se["filas"]:
            ultimo[f["nombre"]] = (f["deuda"], se["fin"])
    movimientos = [{"id": f"x{i}", "nombre": n, "fecha": fecha, "tipo": "prestamo", "monto": d, "nota": "Saldo según el Excel"}
                   for i, (n, (d, fecha)) in enumerate((n, v) for n, v in ultimo.items() if v[0])]
    for se in semanas:
        se.pop("titulo", None)
        for f in se["filas"]:
            f.pop("deuda", None); f["rebajo"] = 0
    with open(dst, "w", encoding="utf-8") as fh:
        json.dump({"semanas": semanas, "movimientos": movimientos, "vacTomadas": {}, "ajusteAguinaldo": {}}, fh, ensure_ascii=False)
    print(f"{len(semanas)} semanas, {len(nombres)} colaboradores")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
