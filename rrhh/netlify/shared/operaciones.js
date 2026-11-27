// Reglas para cambiar los datos de la planilla.
// Se usan igual en la app (celular) y en el servidor, para que ambos lleguen al mismo resultado.
(function (g) {
  const vacia = s => s.filas.every(f => f.horas.every(h => !+h));
  const num = v => { const n = +v; return isFinite(n) ? n : 0; };
  const limpiarFila = f => ({
    nombre: String(f.nombre || '').trim().slice(0, 60),
    horas: Array.from({ length: 7 }, (_, k) => Math.max(0, Math.min(24, num((f.horas || [])[k])))),
    tipo: f.tipo === 'fijo' ? 'fijo' : 'hora',
    tarifa: Math.max(0, num(f.tarifa)),
    nota: String(f.nota || '').slice(0, 200),
    rebajo: Math.max(0, num(f.rebajo)),
    hijos: Math.max(0, Math.min(1e6, Math.round(num(f.hijos)))),   // hijos de piña sembrados (destajo)
    vales: Math.max(0, num(f.vales))                                 // vales que se le descuentan
  });
  const texto = (v, n) => String(v ?? '').trim().slice(0, n);
  const fechaValida = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : '';
  const UNIDADES = ['cajas', 'frutas', 'kg'], CALIDADES = ['primera', 'segunda', 'rechazo'];
  const limpiarLote = l => ({ id: texto(l.id, 40), nombre: texto(l.nombre, 40), sector: texto(l.sector, 40),
    hectareas: Math.max(0, Math.min(10000, num(l.hectareas))), variedad: texto(l.variedad, 40), siembra: fechaValida(l.siembra), activo: l.activo !== false });
  const limpiarCosecha = c => ({ id: texto(c.id, 40), fecha: fechaValida(c.fecha), lote: texto(c.lote, 40),
    cantidad: Math.max(0, Math.min(1e7, num(c.cantidad))), unidad: UNIDADES.includes(c.unidad) ? c.unidad : 'cajas',
    calidad: CALIDADES.includes(c.calidad) ? c.calidad : 'primera', nota: texto(c.nota, 200) });
  const limpiarVenta = v => ({ id: texto(v.id, 40), fecha: fechaValida(v.fecha), cliente: texto(v.cliente, 60), lote: texto(v.lote, 40),
    cantidad: Math.max(0, Math.min(1e7, num(v.cantidad))), unidad: UNIDADES.includes(v.unidad) ? v.unidad : 'cajas',
    precio: Math.max(0, Math.min(1e8, num(v.precio))), pagada: !!v.pagada, fechaPago: fechaValida(v.fechaPago), nota: texto(v.nota, 200) });
  // Agrega o reemplaza un registro por id
  const guardarEn = (lista, reg) => { if (!reg.id) return false; const i = lista.findIndex(x => x.id === reg.id); if (i >= 0) lista[i] = reg; else lista.push(reg); return true; };
  const tarifaValida = v => { const n = num(v); return n > 0 && n < 1000 ? n : 4.5; };

  // Qué puede hacer cada rol
  const PERMISOS = {
    admin: ['fila', 'semanaNueva', 'borrarSemana', 'mov', 'borrarMov', 'mapa', 'todo', 'tarifaHijo', 'ajuste', 'telefono',
            'lote', 'cosecha', 'borrarCosecha', 'venta', 'borrarVenta'],
    encargado: ['fila', 'semanaNueva', 'borrarSemana', 'cosecha', 'borrarCosecha']
  };
  function permitido(op, rol) { return !!(PERMISOS[rol] && PERMISOS[rol].includes(op && op.t)); }

  // Aplica un cambio sobre el estado. Devuelve true si cambió algo.
  function aplicarOp(E, op) {
    E.movimientos ||= []; E.vacTomadas ||= {}; E.ajusteAguinaldo ||= {}; E.ajustes ||= {}; E.telefonos ||= {}; E.lotes ||= []; E.cosechas ||= []; E.ventas ||= [];
    switch (op.t) {
      case 'fila': {
        const s = E.semanas.find(x => x.numero === op.semana); if (!s) return false;
        const f = limpiarFila(op.fila); if (!f.nombre) return false;
        const i = s.filas.findIndex(x => x.nombre === f.nombre);
        if (i >= 0) s.filas[i] = f; else s.filas.push(f);
        return true;
      }
      case 'semanaNueva': {
        const n = op.semana && op.semana.numero, ult = E.semanas[E.semanas.length - 1];
        if (E.semanas.some(x => x.numero === n)) return false;           // ya existe
        if (ult && n !== ult.numero + 1) return false;                   // solo la siguiente
        E.semanas.push({ numero: n, inicio: String(op.semana.inicio), fin: String(op.semana.fin), titulo: '',
          tarifaHijo: tarifaValida(op.semana.tarifaHijo ?? (ult && ult.tarifaHijo)),
          filas: (op.semana.filas || []).map(limpiarFila).filter(f => f.nombre) });
        return true;
      }
      case 'borrarSemana': {
        const ult = E.semanas[E.semanas.length - 1];
        if (!ult || ult.numero !== op.numero || E.semanas.length < 2 || !vacia(ult)) return false;
        E.semanas.pop(); return true;
      }
      case 'mov': {
        const m = op.mov || {};
        if (!m.id || E.movimientos.some(x => x.id === m.id)) return false;
        if (!['prestamo', 'adelanto', 'abono'].includes(m.tipo) || !(num(m.monto) > 0)) return false;
        E.movimientos.push({ id: String(m.id).slice(0, 40), nombre: String(m.nombre).slice(0, 60), tipo: m.tipo,
          monto: num(m.monto), fecha: String(m.fecha).slice(0, 10), nota: String(m.nota || '').slice(0, 200) });
        return true;
      }
      case 'borrarMov': {
        const antes = E.movimientos.length; E.movimientos = E.movimientos.filter(x => x.id !== op.id);
        return E.movimientos.length !== antes;
      }
      case 'mapa': {
        if (!['vacTomadas', 'ajusteAguinaldo'].includes(op.mapa)) return false;
        const v = num(op.valor); if (v) E[op.mapa][op.nombre] = v; else delete E[op.mapa][op.nombre];
        return true;
      }
      case 'tarifaHijo': {
        const s = E.semanas.find(x => x.numero === op.semana); if (!s) return false;
        s.tarifaHijo = tarifaValida(op.valor); return true;
      }
      case 'lote': {
        const l = limpiarLote(op.lote || {}); if (!l.nombre) return false;
        return guardarEn(E.lotes, l);
      }
      case 'cosecha': {
        const c = limpiarCosecha(op.cosecha || {}); if (!c.fecha || !c.lote || !(c.cantidad > 0)) return false;
        return guardarEn(E.cosechas, c);
      }
      case 'borrarCosecha': { const n = E.cosechas.length; E.cosechas = E.cosechas.filter(x => x.id !== op.id); return n !== E.cosechas.length; }
      case 'venta': {
        const v = limpiarVenta(op.venta || {}); if (!v.fecha || !v.cliente || !(v.cantidad > 0)) return false;
        return guardarEn(E.ventas, v);
      }
      case 'borrarVenta': { const n = E.ventas.length; E.ventas = E.ventas.filter(x => x.id !== op.id); return n !== E.ventas.length; }
      case 'telefono': {
        const nombre = String(op.nombre || '').slice(0, 60), tel = String(op.valor || '').replace(/[^\d+]/g, '').slice(0, 16);
        if (!nombre) return false;
        if (tel) E.telefonos[nombre] = tel; else delete E.telefonos[nombre];
        return true;
      }
      case 'ajuste': {
        if (!['siembraImportada'].includes(op.clave)) return false;
        E.ajustes[op.clave] = !!op.valor; return true;
      }
      case 'todo': {
        const d = op.estado;
        if (!d || !Array.isArray(d.semanas) || !d.semanas.length) return false;
        E.semanas = d.semanas.map(s => ({ numero: num(s.numero), inicio: String(s.inicio), fin: String(s.fin), titulo: '', tarifaHijo: tarifaValida(s.tarifaHijo), filas: (s.filas || []).map(limpiarFila) }));
        E.ajustes = { ...(d.ajustes || {}) }; E.telefonos = { ...(d.telefonos || {}) };
        E.lotes = (d.lotes || []).map(limpiarLote).filter(l => l.id && l.nombre);
        E.cosechas = (d.cosechas || []).map(limpiarCosecha).filter(c => c.id && c.fecha);
        E.ventas = (d.ventas || []).map(limpiarVenta).filter(v => v.id && v.fecha);
        E.movimientos = []; (d.movimientos || []).forEach(m => aplicarOp(E, { t: 'mov', mov: m }));
        E.vacTomadas = { ...(d.vacTomadas || {}) }; E.ajusteAguinaldo = { ...(d.ajusteAguinaldo || {}) };
        return true;
      }
    }
    return false;
  }
  g.Operaciones = { aplicarOp, permitido, semanaVacia: vacia };
})(typeof window !== 'undefined' ? window : globalThis);
