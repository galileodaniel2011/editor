// Trae al servidor los cambios del Excel en línea. "El Excel manda": si una semana cambió en el Excel
// desde la última lectura, la app toma esa semana del Excel (se conservan los rebajos de préstamo).
import { getStore } from "@netlify/blobs";
import "../shared/operaciones.js";
import { leerExcel, huella, enlaceDescarga } from "./excel.mjs";

const { aplicarOp } = globalThis.Operaciones;
const almacen = () => getStore({ name: "planilla-gemelas", consistency: "strong" });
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
    if (cambiadas.length || nuevas.length) {
      est.version = (est.version || 0) + 1;
      const w = await st.setJSON("estado", est, { onlyIfMatch: r.etag });
      if (!w.modified) continue;   // alguien guardó al mismo tiempo: se reintenta
    }
    await st.setJSON("excel-huellas", Object.fromEntries(semanasX.map(s => [s.numero, huella(s)])));
    return guardarEstado({ ok: true, semanas: semanasX.length, cambiadas, nuevas,
      mensaje: cambiadas.length || nuevas.length ? "Se trajeron cambios del Excel." : "Sin cambios en el Excel." });
  }
  return guardarEstado({ ok: false, mensaje: "La app estaba ocupada. Se intentará de nuevo." });
}
