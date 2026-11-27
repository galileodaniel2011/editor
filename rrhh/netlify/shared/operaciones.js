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
  const tarifaValida = v => { const n = num(v); return n > 0 && n < 1000 ? n : 4.5; };

  // Qué puede hacer cada rol
  const PERMISOS = {
    admin: ['fila', 'semanaNueva', 'borrarSemana', 'mov', 'borrarMov', 'mapa', 'todo', 'tarifaHijo', 'ajuste', 'telefono'],
    encargado: ['fila', 'semanaNueva', 'borrarSemana']
  };
  function permitido(op, rol) { return !!(PERMISOS[rol] && PERMISOS[rol].includes(op && op.t)); }

  // Aplica un cambio sobre el estado. Devuelve true si cambió algo.
  function aplicarOp(E, op) {
    E.movimientos ||= []; E.vacTomadas ||= {}; E.ajusteAguinaldo ||= {}; E.ajustes ||= {}; E.telefonos ||= {};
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
        E.movimientos = []; (d.movimientos || []).forEach(m => aplicarOp(E, { t: 'mov', mov: m }));
        E.vacTomadas = { ...(d.vacTomadas || {}) }; E.ajusteAguinaldo = { ...(d.ajusteAguinaldo || {}) };
        return true;
      }
    }
    return false;
  }
  g.Operaciones = { aplicarOp, permitido, semanaVacia: vacia };
})(typeof window !== 'undefined' ? window : globalThis);
