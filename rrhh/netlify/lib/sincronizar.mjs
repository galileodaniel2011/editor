// Trae al servidor los cambios del Excel en línea. "El Excel manda": si una semana cambió en el Excel
// desde la última lectura, la app toma esa semana del Excel (se conservan los rebajos de préstamo).
import { getStore } from "@netlify/blobs";
import "../shared/operaciones.js";
import { leerExcel, huella, enlaceDescarga, deudasDelExcel, deudaDeNota } from "./excel.mjs";

const { aplicarOp } = globalThis.Operaciones;
const almacen = () => getStore({ name: "planilla-gemelas", consistency: "strong" });
// Salarios acordados que manda la finca (se copian a la ficha si todavía no tiene salario)
const ACORDADOS = { Oliver: { salario: 1800, unidad: "hora", desde: 49 } };
// Aplica el salario de la ficha (por hora o por semana) a las semanas desde la indicada
function aplicarAcordados(est) {
  let cambio = false;
  est.fichas ||= {};
  for (const [n, a] of Object.entries(ACORDADOS)) {
    const f = est.fichas[n] ||= {};
    if (!f.salario) { Object.assign(f, a); cambio = true; }
  }
  for (const [n, f] of Object.entries(est.fichas)) {
    if (!f.salario || !f.desde || !["hora", "semana"].includes(f.unidad)) continue;   // sin "desde" no se toca ninguna semana
    const tipo = f.unidad === "semana" ? "fijo" : "hora";
    for (const s of est.semanas) {
      if (s.numero < (f.desde || 0)) continue;
      for (const x of s.filas) if (x.nombre === n && (x.tipo !== tipo || +x.tarifa !== f.salario)) { x.tipo = tipo; x.tarifa = f.salario; cambio = true; }
    }
  }
  return cambio;
}
const huellaApp = s => huella({ filas: s.filas.map(f => ({ ...f, hijos: +f.hijos || 0, vales: +f.vales || 0, nota: f.nota || "" })) });

export async function sincronizarExcel(origen = "automático") {
  const st = almacen(), ahora = new Date().toISOString();
  const guardarEstado = async datos => { await st.setJSON("excel-estado", { ultima: ahora, origen, ...datos }); return datos; };
  const url = Netlify.env.get("EXCEL_URL");
  if (!url) return guardarEstado({ ok: false, mensaje: "No hay un Excel configurado." });

  let buffer;
  try {
    const r = await fetch(enlaceDescarga(url), { headers: { "user-agent": "Mozilla/5.0" }, redirect: "follow" });
    const tipo = r.headers.get("content-type") || "";
    if (!r.ok || !tipo.includes("spreadsheet")) return guardarEstado({ ok: false, mensaje: `No se pudo descargar el Excel (respuesta ${r.status}). Revise que siga compartido con "Cualquiera con el enlace".` });
    buffer = Buffer.from(await r.arrayBuffer());
  } catch (e) { return guardarEstado({ ok: false, mensaje: "No se pudo conectar con OneDrive." }); }

  let semanasX;
  try { semanasX = await leerExcel(buffer); }
  catch (e) { return guardarEstado({ ok: false, mensaje: "El archivo no se pudo leer como Excel." }); }
  if (!semanasX.length) return guardarEstado({ ok: false, mensaje: "El Excel no tiene hojas de semanas." });

  const previas = (await st.get("excel-huellas", { type: "json" })) || {};
  const deudas = deudasDelExcel(semanasX);   // rebajos y préstamos que salen de las notas con "debe"
  for (let intento = 0; intento < 6; intento++) {
    const r = await st.getWithMetadata("estado", { type: "json" });
    if (r === null) return guardarEstado({ ok: false, mensaje: "La app todavía no está instalada." });
    const est = r.data, cambiadas = [], nuevas = [];
    for (const sx of semanasX) {
      const h = huella(sx), enApp = est.semanas.find(s => s.numero === sx.numero);
      if (!enApp) {
        const ult = est.semanas[est.semanas.length - 1];
        if (ult && sx.numero === ult.numero + 1 && aplicarOp(est, { t: "semanaNueva", semana: { numero: sx.numero, inicio: sx.inicio, fin: sx.fin, filas: sx.filas } })) nuevas.push(sx.numero);
        continue;
      }
      if (previas[sx.numero] === h || huellaApp(enApp) === h) continue;   // el Excel no cambió, o ya está igual
      const rebajos = Object.fromEntries(enApp.filas.filter(f => +f.rebajo).map(f => [f.nombre, f.rebajo]));
      aplicarOp(est, { t: "semanaCompleta", numero: sx.numero, filas: sx.filas.map(f => ({ ...f, rebajo: rebajos[f.nombre] || 0 })) });
      cambiadas.push(sx.numero);
    }
    // Deudas del Excel: rebajo de cada semana y préstamos nuevos (reemplazan a los que ya se habían sacado del Excel)
    let deudaCambio = false;
    for (const s of est.semanas) {
      const enExcel = semanasX.find(x => x.numero === s.numero); if (!enExcel) continue;
      const rx = deudas.rebajos[s.numero] || {};
      for (const f of s.filas) {
        const fx = enExcel.filas.find(x => x.nombre === f.nombre);
        if (!fx || deudaDeNota(fx.nota) === null) continue;   // sin dato de deuda en la nota: se deja el rebajo de la app
        const nuevo = rx[f.nombre] || 0;
        if ((+f.rebajo || 0) !== nuevo) { f.rebajo = nuevo; deudaCambio = true; }
      }
    }
    const viejos = est.movimientos || [];
    const tmp = { semanas: [], movimientos: viejos.filter(m => !/^x\d+$/.test(m.id) && !m.id.startsWith("xl-")) };
    deudas.prestamos.forEach(m => aplicarOp(tmp, { t: "mov", mov: m }));
    if (JSON.stringify(tmp.movimientos) !== JSON.stringify(viejos)) { est.movimientos = tmp.movimientos; deudaCambio = true; }

    // Reparación: la tarifa de cada semana del Excel vuelve a ser la del Excel, salvo desde la semana acordada en la ficha
    let reparadas = 0;
    for (const s of est.semanas) {
      const sx = semanasX.find(x => x.numero === s.numero); if (!sx) continue;
      for (const f of s.filas) {
        const fi = (est.fichas || {})[f.nombre] || {};
        if (fi.salario && fi.desde && ["hora", "semana"].includes(fi.unidad) && s.numero >= fi.desde) continue;
        const fx = sx.filas.find(x => x.nombre === f.nombre);
        if (fx && (f.tipo !== fx.tipo || +f.tarifa !== +fx.tarifa)) { f.tipo = fx.tipo; f.tarifa = fx.tarifa; reparadas++; }
      }
    }
    const tarifaCambio = aplicarAcordados(est) || reparadas > 0;
    if (cambiadas.length || nuevas.length || deudaCambio || tarifaCambio) {
      est.version = (est.version || 0) + 1;
      const w = await st.setJSON("estado", est, { onlyIfMatch: r.etag });
      if (!w.modified) continue;   // alguien guardó al mismo tiempo: se reintenta
      try {
        const h = await st.getWithMetadata("historial", { type: "json" });
        const lista = (h && h.data) || [];
        lista.push({ fecha: ahora, usuario: `Excel (${origen})`, op: JSON.stringify({ t: "excel", cambiadas, nuevas, deudas: deudaCambio, tarifasReparadas: reparadas }) });
        await st.setJSON("historial", lista.slice(-2000), h ? { onlyIfMatch: h.etag } : { onlyIfNew: true });
      } catch {}
    }
    await st.setJSON("excel-huellas", Object.fromEntries(semanasX.map(s => [s.numero, huella(s)])));
    return guardarEstado({ ok: true, semanas: semanasX.length, cambiadas, nuevas, deudas: deudaCambio,
      tarifas: tarifaCambio, reparadas, mensaje: reparadas ? `Se corrigieron ${reparadas} tarifas para que coincidan con el Excel.` : cambiadas.length || nuevas.length || deudaCambio || tarifaCambio ? "Se trajeron cambios del Excel." : "Sin cambios en el Excel." });
  }
  return guardarEstado({ ok: false, mensaje: "La app estaba ocupada. Se intentará de nuevo." });
}
