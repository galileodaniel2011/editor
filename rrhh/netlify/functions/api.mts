// Servidor de la planilla: usuarios con PIN, datos compartidos y cambios.
import { getStore } from "@netlify/blobs";
import { createHmac, randomBytes, scryptSync, timingSafeEqual, randomUUID } from "node:crypto";
import "../shared/operaciones.js";
// Datos iniciales sacados del Excel (no está en el repositorio público).
import semilla from "../datos/semilla.json";
import siembraExcel from "../datos/siembra.json";
import { sincronizarExcel } from "../lib/sincronizar.mjs";

const { aplicarOp, permitido } = (globalThis as any).Operaciones;
const almacen = () => getStore({ name: "planilla-gemelas", consistency: "strong" });
const DIAS_SESION = 60;
const MAX_INTENTOS = 5;
const BLOQUEO_MIN = 15;

type Usuario = { id: string; nombre: string; rol: "admin" | "encargado"; sal: string; hash: string; pv: number };
type Sesion = { u: string; pv: number; exp: number };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const error = (mensaje: string, status = 400, extra = {}) => json({ error: mensaje, ...extra }, status);

// ---------- Historial de cambios (quién, cuándo y qué) ----------
async function guardarHistorial(usuario: string, ops: any[]) {
  const st = almacen();
  for (let i = 0; i < 4; i++) {
    const r = await st.getWithMetadata("historial", { type: "json" }) as any;
    const lista = (r && r.data) || [];
    const fecha = new Date().toISOString();
    ops.forEach(op => lista.push({ fecha, usuario, op: JSON.stringify(op).slice(0, 600) }));
    const nueva = lista.slice(-2000);
    const w = r ? await st.setJSON("historial", nueva, { onlyIfMatch: r.etag }) : await st.setJSON("historial", nueva, { onlyIfNew: true });
    if (w.modified) return;
  }
}

// ---------- PIN ----------
const pinValido = (pin: unknown) => typeof pin === "string" && /^\d{4}$/.test(pin);
function hashPin(pin: string, sal = randomBytes(16).toString("hex")) {
  return { sal, hash: scryptSync(pin, sal, 32).toString("hex") };
}
function pinCorrecto(pin: string, u: Usuario) {
  const a = Buffer.from(hashPin(pin, u.sal).hash, "hex"), b = Buffer.from(u.hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------- Sesión firmada ----------
function secreto() {
  const s = Netlify.env.get("SESSION_SECRET");
  if (!s || s.length < 32) throw new Error("Falta SESSION_SECRET");
  return s;
}
const firmar = (texto: string) => createHmac("sha256", secreto()).update(texto).digest("base64url");
function crearToken(u: Usuario) {
  const cuerpo = Buffer.from(JSON.stringify({ u: u.id, pv: u.pv, exp: Date.now() + DIAS_SESION * 864e5 } as Sesion)).toString("base64url");
  return `${cuerpo}.${firmar(cuerpo)}`;
}
async function quienEs(req: Request): Promise<Usuario | null> {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  const [cuerpo, firma] = t.split(".");
  if (!cuerpo || !firma) return null;
  const esperado = Buffer.from(firmar(cuerpo)), dado = Buffer.from(firma);
  if (esperado.length !== dado.length || !timingSafeEqual(esperado, dado)) return null;
  let s: Sesion;
  try { s = JSON.parse(Buffer.from(cuerpo, "base64url").toString()); } catch { return null; }
  if (!s.exp || s.exp < Date.now()) return null;
  const u = (await leerUsuarios()).lista.find(x => x.id === s.u);
  return u && u.pv === s.pv ? u : null; // si le cambiaron el PIN o lo quitaron, la sesión ya no sirve
}

// ---------- Almacenamiento ----------
async function leerUsuarios(): Promise<{ lista: Usuario[]; etag?: string }> {
  const r = await almacen().getWithMetadata("usuarios", { type: "json" });
  return r === null ? { lista: [] } : { lista: (r.data as any).lista || [], etag: r.etag };
}
async function guardarUsuarios(cambio: (lista: Usuario[]) => string | void) {
  for (let i = 0; i < 5; i++) {
    const { lista, etag } = await leerUsuarios();
    const fallo = cambio(lista);
    if (fallo) return fallo;
    const r = etag ? await almacen().setJSON("usuarios", { lista }, { onlyIfMatch: etag })
                   : await almacen().setJSON("usuarios", { lista }, { onlyIfNew: true });
    if (r.modified) return;
  }
  return "Otra persona estaba guardando. Intente de nuevo.";
}
async function leerEstado() {
  const r = await almacen().getWithMetadata("estado", { type: "json" });
  return r === null ? null : { estado: r.data as any, etag: r.etag };
}
const publico = (u: Usuario) => ({ id: u.id, nombre: u.nombre, rol: u.rol });

// ---------- Intentos fallidos ----------
async function bloqueado(id: string) {
  const r = (await almacen().get(`intentos/${id}`, { type: "json" })) as { n: number; hasta: number } | null;
  return r && r.hasta > Date.now() ? Math.ceil((r.hasta - Date.now()) / 60000) : 0;
}
async function anotarFallo(id: string) {
  const r = ((await almacen().get(`intentos/${id}`, { type: "json" })) as { n: number; hasta: number } | null) || { n: 0, hasta: 0 };
  const n = r.hasta && r.hasta < Date.now() ? 1 : r.n + 1;
  await almacen().setJSON(`intentos/${id}`, { n: n >= MAX_INTENTOS ? 0 : n, hasta: n >= MAX_INTENTOS ? Date.now() + BLOQUEO_MIN * 6e4 : 0 });
  return MAX_INTENTOS - n;
}

// ---------- Rutas ----------
export default async (req: Request) => {
  const ruta = new URL(req.url).pathname.replace(/^\/api\//, "");
  const cuerpo = req.method === "POST" ? await req.json().catch(() => ({})) : {};

  try {
    // La app avisa cuando algo falla en la pantalla (queda en el registro de Netlify para corregirlo)
    if (ruta === "error" && req.method === "POST") {
      const quien = await quienEs(req).catch(() => null);
      console.error("ERROR EN LA APP", JSON.stringify({ usuario: quien ? quien.nombre : "sin sesión", ...cuerpo }).slice(0, 3000));
      return json({ ok: true });
    }

    // Pantalla de entrada: ¿ya está instalada? ¿quiénes pueden entrar?
    if (ruta === "inicio" && req.method === "GET") {
      const { lista } = await leerUsuarios();
      return json({ configurado: lista.length > 0, usuarios: lista.map(u => ({ id: u.id, nombre: u.nombre })) });
    }

    // Primera vez: crear al administrador con el código de instalación
    if (ruta === "instalar" && req.method === "POST") {
      const codigo = Netlify.env.get("CODIGO_INSTALACION");
      if (!codigo || cuerpo.codigo !== codigo) return error("El código de instalación no es correcto.", 403);
      const nombre = String(cuerpo.nombre || "").trim().slice(0, 40);
      if (!nombre) return error("Escriba su nombre.");
      if (!pinValido(cuerpo.pin)) return error("El PIN debe tener 4 números.");
      const admin: Usuario = { id: randomUUID(), nombre, rol: "admin", pv: 1, ...hashPin(cuerpo.pin) };
      const fallo = await guardarUsuarios(lista => { if (lista.length) return "La app ya está instalada."; lista.push(admin); });
      if (fallo) return error(fallo, 409);
      if (!(await leerEstado())) {
        const base = { semanas: [], movimientos: [], vacTomadas: {}, ajusteAguinaldo: {} };
        const desde = cuerpo.estadoLocal && Array.isArray(cuerpo.estadoLocal.semanas) && cuerpo.estadoLocal.semanas.length ? cuerpo.estadoLocal : semilla;
        aplicarOp(base, { t: "todo", estado: desde });
        await almacen().setJSON("estado", { ...base, version: 1 }, { onlyIfNew: true });
      }
      return json({ token: crearToken(admin), usuario: publico(admin) });
    }

    // Entrar con PIN
    if (ruta === "entrar" && req.method === "POST") {
      const u = (await leerUsuarios()).lista.find(x => x.id === cuerpo.id);
      if (!u) return error("Ese usuario ya no existe.", 404);
      const min = await bloqueado(u.id);
      if (min) return error(`Demasiados intentos. Espere ${min} min.`, 429);
      if (!pinValido(cuerpo.pin) || !pinCorrecto(cuerpo.pin, u)) {
        const quedan = await anotarFallo(u.id);
        return error(quedan > 0 ? `PIN incorrecto. Le quedan ${quedan} intentos.` : `Demasiados intentos. Espere ${BLOQUEO_MIN} min.`, 401);
      }
      await almacen().delete(`intentos/${u.id}`);
      return json({ token: crearToken(u), usuario: publico(u) });
    }

    // De aquí en adelante hay que haber entrado
    const yo = await quienEs(req);
    if (!yo) return error("Su sesión venció. Entre de nuevo.", 401);

    if (ruta === "datos" && req.method === "GET") {
      const e = await leerEstado();
      return e ? json({ estado: e.estado, version: e.estado.version, usuario: publico(yo) }) : error("Todavía no hay datos.", 404);
    }

    // Recibir cambios (pueden venir varios juntos si el celular estuvo sin señal)
    if (ruta === "cambios" && req.method === "POST") {
      const ops = Array.isArray(cuerpo.ops) ? cuerpo.ops.slice(0, 500) : [];
      for (let i = 0; i < 6; i++) {
        const e = await leerEstado();
        if (!e) return error("Todavía no hay datos.", 404);
        const est = e.estado;
        let rechazados = 0;
        const hoy = new Date().toISOString().slice(0, 10);
        // Respaldo del día: el estado como estaba antes del primer cambio de cada día
        await almacen().setJSON(`respaldo-${hoy}`, est, { onlyIfNew: true }).catch(() => {});
        const hechos: any[] = [];
        for (const op of ops) { if (permitido(op, yo.rol) && aplicarOp(est, op)) hechos.push(op); else if (!permitido(op, yo.rol)) rechazados++; }
        est.version = (est.version || 0) + 1;
        const r = await almacen().setJSON("estado", est, { onlyIfMatch: e.etag });
        if (r.modified) {
          if (hechos.length) await guardarHistorial(yo.nombre, hechos).catch(() => {});
          return json({ estado: est, version: est.version, rechazados });
        }
      }
      return error("Hay muchos cambios al mismo tiempo. Intente de nuevo.", 409);
    }

    // Historial de cambios (solo administrador)
    if (ruta === "historial" && req.method === "GET") {
      if (yo.rol !== "admin") return error("Solo el administrador puede ver el historial.", 403);
      const lista = ((await almacen().get("historial", { type: "json" })) || []) as any[];
      const { blobs } = await almacen().list({ prefix: "respaldo-" });
      return json({ historial: lista.slice(-300).reverse(), respaldos: blobs.map(b => b.key.slice(9)).sort().reverse() });
    }

    // Siembra de semanas anteriores sacada del Excel (se trae una sola vez desde la app)
    if (ruta === "siembra-excel" && req.method === "GET") {
      if (yo.rol !== "admin") return error("Solo el administrador puede traer la siembra.", 403);
      return json({ registros: siembraExcel });
    }

    // Excel en línea: ver la última lectura o leerlo ahora (solo administrador)
    if (ruta === "excel") {
      if (yo.rol !== "admin") return error("Solo el administrador puede ver el Excel.", 403);
      if (req.method === "POST") await sincronizarExcel(`a mano por ${yo.nombre}`);
      return json({ configurado: !!Netlify.env.get("EXCEL_URL"), estado: await almacen().get("excel-estado", { type: "json" }) });
    }

    // Usuarios (solo administrador)
    if (ruta === "usuarios") {
      if (yo.rol !== "admin") return error("Solo el administrador puede manejar usuarios.", 403);
      if (req.method === "GET") return json({ usuarios: (await leerUsuarios()).lista.map(publico) });
      const accion = cuerpo.accion;
      let fallo: string | void;
      if (accion === "crear") {
        const nombre = String(cuerpo.nombre || "").trim().slice(0, 40);
        if (!nombre) return error("Escriba el nombre.");
        if (!pinValido(cuerpo.pin)) return error("El PIN debe tener 4 números.");
        const rol = cuerpo.rol === "admin" ? "admin" : "encargado";
        fallo = await guardarUsuarios(lista => {
          if (lista.some(u => u.nombre.toLowerCase() === nombre.toLowerCase())) return "Ya hay un usuario con ese nombre.";
          lista.push({ id: randomUUID(), nombre, rol, pv: 1, ...hashPin(cuerpo.pin) });
        });
      } else if (accion === "pin") {
        if (!pinValido(cuerpo.pin)) return error("El PIN debe tener 4 números.");
        fallo = await guardarUsuarios(lista => {
          const u = lista.find(x => x.id === cuerpo.id); if (!u) return "Ese usuario ya no existe.";
          Object.assign(u, hashPin(cuerpo.pin), { pv: u.pv + 1 });
        });
        if (!fallo) await almacen().delete(`intentos/${cuerpo.id}`);
      } else if (accion === "quitar") {
        fallo = await guardarUsuarios(lista => {
          const i = lista.findIndex(x => x.id === cuerpo.id); if (i < 0) return "Ese usuario ya no existe.";
          if (lista[i].id === yo.id) return "No puede quitarse a usted mismo.";
          lista.splice(i, 1);
        });
      } else return error("Acción desconocida.");
      if (fallo) return error(fallo, 409);
      const lista = (await leerUsuarios()).lista;
      // Si cambió su propio PIN, se le da una sesión nueva para que no lo saque
      const yoNuevo = lista.find(u => u.id === yo.id)!;
      return json({ usuarios: lista.map(publico), token: yoNuevo.pv !== yo.pv ? crearToken(yoNuevo) : undefined });
    }

    return error("No encontrado.", 404);
  } catch (e) {
    console.error(e);
    return error("Error del servidor. Intente de nuevo.", 500);
  }
};

export const config = { path: "/api/*" };
