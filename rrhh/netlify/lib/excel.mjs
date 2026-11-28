// Lee el Excel de planillas (una hoja por semana) y lo convierte en semanas de la app.
// Mismas reglas que tools/importar_excel.py, más la tabla de siembra de cada hoja.
import ExcelJS from "exceljs";
import { createHash } from "node:crypto";

const INICIO = "2025-12-26"; // viernes de la semana 1
const DIAS = ["B", "C", "D", "E", "F", "G", "H"];
// Nombres distintos que son la misma persona (confirmado por la finca)
const ALIAS = { "Daniel operador": "Daniel G", Will: "Wilberth", Tono: "Toño" };
const ENCABEZADOS = ["COLABORADOR", "HORAS", "TOTAL", "PLANILLA", "PROYECTO", "DESGLOCE"];

const num = v => { const n = typeof v === "object" && v !== null ? Number(v.result) : Number(v); return Number.isFinite(n) ? n : 0; };
const sumarDias = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const texto = c => { const v = c.value; if (v == null) return ""; if (typeof v === "object") return String(v.richText ? v.richText.map(t => t.text).join("") : (v.result ?? v.text ?? "")); return String(v); };
const formula = c => { try { return c.formula || ""; } catch { return ""; } };

// Convierte el enlace para compartir de OneDrive en uno de descarga directa
export function enlaceDescarga(compartir) {
  const m = String(compartir).match(/1drv\.ms\/[a-z]\/c\/([0-9a-f]+)\/([A-Za-z0-9_-]+)/i);
  if (!m) return compartir; // ya es un enlace de descarga
  return `https://my.microsoftpersonalcontent.com/personal/${m[1].toLowerCase()}/_layouts/15/download.aspx?share=${m[2]}`;
}

function tarifa(c) {
  const f = formula(c);
  if (f && f.includes("I")) { const m = f.match(/(\d{3,6}(?:\.\d+)?)/); if (m) return { tipo: "hora", tarifa: Number(m[1]) }; }
  if (!f && typeof c.value === "number") return { tipo: "fijo", tarifa: c.value };
  return null;
}

function siembraDeHoja(ws) {
  // Busca el encabezado "Sembrador | Salario Sem" (formato nuevo) o "Horas | Siembra" (formato viejo)
  let hdr = null;
  ws.eachRow((row, r) => { for (let c = 12; c < 22; c++) {
    const a = texto(row.getCell(c)).trim(), b = texto(row.getCell(c + 1)).trim();
    if (a === "Sembrador" && b === "Salario Sem") hdr = { tipo: "nuevo", r, c };
    if (a === "Horas" && b === "Siembra") hdr = { tipo: "viejo", r, c };
  } });
  const out = {};
  if (!hdr) return out;
  for (let r = hdr.r + 1; r < hdr.r + 10; r++) {
    const row = ws.getRow(r), cel = k => row.getCell(hdr.c + k);
    let nom, hijos, vales;
    if (hdr.tipo === "nuevo") { nom = texto(cel(0)); hijos = num(cel(2).value); vales = num(cel(4).value); }
    else { nom = texto(cel(-1)); hijos = num(cel(4).value); vales = num(cel(2).value); }
    nom = nom.trim(); if (!nom || nom === "Totales:") continue;
    nom = ALIAS[nom] || nom;
    if (hijos > 0 || vales > 0) out[nom] = { hijos: Math.round(hijos), vales };
  }
  return out;
}

export async function leerExcel(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb.worksheets.map((ws, i) => {
    const filas = [];
    ws.eachRow((row, r) => {
      let nombre = texto(row.getCell("A")).trim();
      if (!nombre || ENCABEZADOS.some(h => nombre.toUpperCase().startsWith(h))) return;
      if (!formula(row.getCell("I")).startsWith("B")) return;   // solo filas de trabajadores
      const t = tarifa(row.getCell("J")); if (!t) return;
      nombre = ALIAS[nombre] || nombre;
      filas.push({ nombre, horas: DIAS.map(c => num(row.getCell(c).value)), tipo: t.tipo, tarifa: t.tarifa,
        nota: texto(row.getCell("K")).trim().slice(0, 200), hijos: 0, vales: 0 });
    });
    const sb = siembraDeHoja(ws);
    filas.forEach(f => { if (sb[f.nombre]) Object.assign(f, sb[f.nombre]); });
    const inicio = sumarDias(INICIO, 7 * i);
    return { numero: i + 1, inicio, fin: sumarDias(inicio, 6), filas };
  });
}

// Huella de una semana: si cambia, la semana cambió en el Excel
export const huella = s => createHash("sha256").update(JSON.stringify(s.filas.map(f => [f.nombre, f.horas, f.tipo, f.tarifa, f.nota, f.hijos, f.vales]))).digest("hex").slice(0, 20);

// Deuda que dice la nota del Excel: "Pague y debe 170000", "debe 15 mil", "debe 30 mil y 10 mil de un repuesto".
// "Pague" solo = no debe nada. Si la nota habla de "abonado" o no se entiende, devuelve null (no se toca).
export function deudaDeNota(nota) {
  const t = String(nota || "").toLowerCase().replace(/[.,]/g, "");
  if (/abon/.test(t)) return null;
  const i = t.indexOf("debe");
  if (i < 0) return /pagu/.test(t) && !/\d/.test(t) ? 0 : null;
  let total = 0, hay = false;
  for (const m of t.slice(i + 4).matchAll(/(\d+(?:\s\d{3})*)\s*(mil)?/g)) {
    const n = Number(m[1].replace(/\s/g, "")); if (!n) continue;
    total += m[2] ? n * 1000 : n; hay = true;
  }
  return hay ? total : null;
}

// Recorre las semanas en orden: si la deuda baja, es un rebajo de esa semana; si sube, es un préstamo nuevo.
export function deudasDelExcel(semanas) {
  const previa = {}, rebajos = {}, prestamos = [];
  for (const s of semanas) for (const f of s.filas) {
    const d = deudaDeNota(f.nota); if (d === null) continue;
    const antes = previa[f.nombre] || 0;
    if (d > antes) prestamos.push({ id: `xl-${s.numero}-${f.nombre}`.slice(0, 40), nombre: f.nombre, fecha: s.inicio, tipo: "prestamo", monto: d - antes, nota: `Según el Excel, semana ${s.numero}` });
    if (d < antes) (rebajos[s.numero] ||= {})[f.nombre] = antes - d;
    previa[f.nombre] = d;
  }
  return { rebajos, prestamos, saldos: previa };
}
