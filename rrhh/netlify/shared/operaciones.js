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
  const UNIDADES = ['kg', 'cajas', 'frutas'], CALIDADES = ['iqf', 'jugo', 'rechazo'];
  // Antes se usaba primera/segunda: se convierten a IQF/jugo
  const calidad = c => ({ primera: 'iqf', segunda: 'jugo' })[c] || (CALIDADES.includes(c) ? c : 'iqf');
  const limpiarLote = l => ({ id: texto(l.id, 40), nombre: texto(l.nombre, 40), sector: texto(l.sector, 40),
    hectareas: Math.max(0, Math.min(10000, num(l.hectareas))), variedad: texto(l.variedad, 40), siembra: fechaValida(l.siembra), activo: l.activo !== false });
  const limpiarCosecha = c => ({ id: texto(c.id, 40), fecha: fechaValida(c.fecha), lote: texto(c.lote, 40),
    cantidad: Math.max(0, Math.min(1e8, num(c.cantidad))), unidad: UNIDADES.includes(c.unidad) ? c.unidad : 'kg',
    calidad: calidad(c.calidad), nota: texto(c.nota, 200) });
  const limpiarVenta = v => ({ id: texto(v.id, 40), fecha: fechaValida(v.fecha), cliente: texto(v.cliente, 60), lote: texto(v.lote, 40),
    cantidad: Math.max(0, Math.min(1e8, num(v.cantidad))), unidad: UNIDADES.includes(v.unidad) ? v.unidad : 'kg',
    destino: v.destino === 'jugo' ? 'jugo' : 'iqf', contrato: texto(v.contrato, 40),
    precio: Math.max(0, Math.min(1e8, num(v.precio))), pagada: !!v.pagada, fechaPago: fechaValida(v.fechaPago), nota: texto(v.nota, 200) });
  const UNID_INS = ['L', 'kg', 'mL', 'g', 'unidad'];
  const TIPOS_INS = ['abono', 'plagas', 'enfermedades', 'bioestimulante', 'induccion', 'otro'];
  const limpiarInsumo = x => ({ id: texto(x.id, 40), nombre: texto(x.nombre, 60), tipo: TIPOS_INS.includes(x.tipo) ? x.tipo : 'otro',
    ingrediente: texto(x.ingrediente, 80), fabricante: texto(x.fabricante, 60), unidad: UNID_INS.includes(x.unidad) ? x.unidad : 'L',
    aprobado: !!x.aprobado, registro: texto(x.registro, 60), carencia: Math.max(0, Math.min(365, Math.round(num(x.carencia)))),
    nota: texto(x.nota, 200), activo: x.activo !== false });
  const limpiarCompra = x => ({ id: texto(x.id, 40), fecha: fechaValida(x.fecha), insumo: texto(x.insumo, 40),
    cantidad: Math.max(0, Math.min(1e7, num(x.cantidad))), proveedor: texto(x.proveedor, 60), factura: texto(x.factura, 40),
    loteInsumo: texto(x.loteInsumo, 40), costo: Math.max(0, Math.min(1e9, num(x.costo))) });
  const limpiarBitacora = x => ({ id: texto(x.id, 40), fecha: fechaValida(x.fecha), lote: texto(x.lote, 40),
    tipo: x.tipo === 'aplicacion' ? 'aplicacion' : 'labor', labor: texto(x.labor, 40), insumo: texto(x.insumo, 40),
    cantidad: Math.max(0, Math.min(1e7, num(x.cantidad))), area: Math.max(0, Math.min(10000, num(x.area))),
    metodo: texto(x.metodo, 40), motivo: texto(x.motivo, 100), responsable: texto(x.responsable, 60), nota: texto(x.nota, 200) });
  const limpiarCiclo = x => ({ id: texto(x.id, 40), lote: texto(x.lote, 40), tipo: x.tipo === 'soca' ? 'soca' : 'planta',
    inicio: fechaValida(x.inicio), plantas: Math.max(0, Math.min(1e7, Math.round(num(x.plantas)))),
    induccion: fechaValida(x.induccion), metodo: texto(x.metodo, 80),
    diasACosecha: Math.max(60, Math.min(300, Math.round(num(x.diasACosecha)) || 150)),
    frutasPorCaja: Math.max(1, Math.min(30, Math.round(num(x.frutasPorCaja)) || 8)),
    pesoFruta: Math.max(0.3, Math.min(5, num(x.pesoFruta) || 1.8)),     // kg promedio por fruta, para estimar la cosecha
    cerrado: !!x.cerrado, fechaCierre: fechaValida(x.fechaCierre), nota: texto(x.nota, 200) });
  const CATEGORIAS_GASTO = ['transporte', 'empaque', 'maquinaria', 'alquiler', 'certificacion', 'mantenimiento', 'otro'];
  // Expediente del trabajador: solo texto corto, fechas y números
  const CAMPOS_FICHA = { cedula: 30, puesto: 60, direccion: 200, emergencia: 80, emergenciaTel: 20, banco: 40, cuenta: 40, asegurado: 30, motivoSalida: 120, notas: 500 };
  function limpiarFicha(f) {
    const x = {}, fechaOk = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '';
    for (const [k, max] of Object.entries(CAMPOS_FICHA)) { const v = String(f[k] ?? '').trim().slice(0, max); if (v) x[k] = v; }
    for (const k of ['nacimiento', 'ingreso', 'salida']) { const v = fechaOk(f[k]); if (v) x[k] = v; }
    if (['efectivo', 'sinpe', 'transferencia'].includes(f.pago)) x.pago = f.pago;
    if (f.ccss === true || f.ccss === false) x.ccss = f.ccss;
    if (+f.salario > 0) { x.salario = Math.round(+f.salario * 100) / 100; x.unidad = ['hora', 'dia', 'semana', 'mes'].includes(f.unidad) ? f.unidad : 'hora'; if (+f.desde >= 1) x.desde = Math.min(999, Math.floor(+f.desde)); }
    return x;
  }
  const limpiarGasto = x => ({ id: texto(x.id, 40), fecha: fechaValida(x.fecha), lote: texto(x.lote, 40),
    categoria: CATEGORIAS_GASTO.includes(x.categoria) ? x.categoria : 'otro', monto: Math.max(0, Math.min(1e10, num(x.monto))), nota: texto(x.nota, 200) });
  // Horas de la semana repartidas por lote: { idLote: horas }
  const limpiarReparto = r => Object.fromEntries(Object.entries(r || {}).slice(0, 60)
    .map(([k, v]) => [texto(k, 40), Math.max(0, Math.min(10000, num(v)))]).filter(([k, v]) => k && v > 0));
  const limpiarContrato = x => ({ id: texto(x.id, 40), cliente: texto(x.cliente, 60), destino: x.destino === 'jugo' ? 'jugo' : 'iqf',
    precioKg: Math.max(0, Math.min(1e6, num(x.precioKg))), desde: fechaValida(x.desde), hasta: fechaValida(x.hasta), nota: texto(x.nota, 200) });
  // Agrega o reemplaza un registro por id
  const guardarEn = (lista, reg) => { if (!reg.id) return false; const i = lista.findIndex(x => x.id === reg.id); if (i >= 0) lista[i] = reg; else lista.push(reg); return true; };
  const tarifaValida = v => { const n = num(v); return n > 0 && n < 1000 ? n : 4.5; };

  // Qué puede hacer cada rol
  const PERMISOS = {
    admin: ['fila', 'semanaNueva', 'borrarSemana', 'mov', 'borrarMov', 'mapa', 'todo', 'tarifaHijo', 'ajuste', 'telefono', 'ficha',
            'lote', 'cosecha', 'borrarCosecha', 'venta', 'borrarVenta',
            'insumo', 'compra', 'borrarCompra', 'bitacora', 'borrarBitacora', 'ciclo', 'borrarCiclo', 'reparto', 'gasto', 'borrarGasto', 'contrato', 'borrarContrato'],
    encargado: ['fila', 'semanaNueva', 'borrarSemana', 'cosecha', 'borrarCosecha', 'bitacora', 'borrarBitacora', 'ciclo', 'reparto']
  };
  function permitido(op, rol) { return !!(PERMISOS[rol] && PERMISOS[rol].includes(op && op.t)); }

  // Aplica un cambio sobre el estado. Devuelve true si cambió algo.
  function aplicarOp(E, op) {
    E.movimientos ||= []; E.vacTomadas ||= {}; E.ajusteAguinaldo ||= {}; E.ajustes ||= {}; E.telefonos ||= {}; E.fichas ||= {}; E.lotes ||= []; E.cosechas ||= []; E.ventas ||= []; E.insumos ||= []; E.compras ||= []; E.bitacora ||= []; E.ciclos ||= []; E.gastos ||= []; E.contratos ||= [];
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
      case 'semanaCompleta': {   // solo la usa el servidor al traer una semana del Excel (no está en PERMISOS)
        const s = E.semanas.find(x => x.numero === op.numero); if (!s) return false;
        s.filas = (op.filas || []).map(limpiarFila).filter(f => f.nombre);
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
      case 'insumo': { const x = limpiarInsumo(op.insumo || {}); return !!x.nombre && guardarEn(E.insumos, x); }
      case 'compra': {
        const x = limpiarCompra(op.compra || {}); if (!x.fecha || !x.insumo || !(x.cantidad > 0)) return false;
        return guardarEn(E.compras, x);
      }
      case 'borrarCompra': { const n = E.compras.length; E.compras = E.compras.filter(x => x.id !== op.id); return n !== E.compras.length; }
      case 'bitacora': {
        const x = limpiarBitacora(op.registro || {}); if (!x.fecha || !x.lote) return false;
        if (x.tipo === 'aplicacion' && (!x.insumo || !(x.cantidad > 0))) return false;
        if (x.tipo === 'labor' && !x.labor) return false;
        return guardarEn(E.bitacora, x);
      }
      case 'borrarBitacora': { const n = E.bitacora.length; E.bitacora = E.bitacora.filter(x => x.id !== op.id); return n !== E.bitacora.length; }
      case 'ciclo': {
        const x = limpiarCiclo(op.ciclo || {}); if (!x.lote || !x.inicio) return false;
        if (x.induccion && x.induccion < x.inicio) return false;
        return guardarEn(E.ciclos, x);
      }
      case 'borrarCiclo': { const n = E.ciclos.length; E.ciclos = E.ciclos.filter(x => x.id !== op.id); return n !== E.ciclos.length; }
      case 'contrato': {
        const x = limpiarContrato(op.contrato || {}); if (!x.cliente || !(x.precioKg > 0) || !x.desde) return false;
        if (x.hasta && x.hasta < x.desde) return false;
        return guardarEn(E.contratos, x);
      }
      case 'borrarContrato': { const n = E.contratos.length; E.contratos = E.contratos.filter(x => x.id !== op.id); return n !== E.contratos.length; }
      case 'reparto': {
        const s = E.semanas.find(x => x.numero === op.semana); if (!s) return false;
        s.reparto = limpiarReparto(op.horas); return true;
      }
      case 'gasto': {
        const x = limpiarGasto(op.gasto || {}); if (!x.fecha || !(x.monto > 0)) return false;
        return guardarEn(E.gastos, x);
      }
      case 'borrarGasto': { const n = E.gastos.length; E.gastos = E.gastos.filter(x => x.id !== op.id); return n !== E.gastos.length; }
      case 'telefono': {
        const nombre = String(op.nombre || '').slice(0, 60), tel = String(op.valor || '').replace(/[^\d+]/g, '').slice(0, 16);
        if (!nombre) return false;
        if (tel) E.telefonos[nombre] = tel; else delete E.telefonos[nombre];
        return true;
      }
      case 'ficha': {
        const nombre = String(op.nombre || '').slice(0, 60); if (!nombre) return false;
        const x = limpiarFicha(op.ficha || {});
        if (Object.keys(x).length) E.fichas[nombre] = x; else delete E.fichas[nombre];
        return true;
      }
      case 'ajuste': {
        if (!['siembraImportada'].includes(op.clave)) return false;
        E.ajustes[op.clave] = !!op.valor; return true;
      }
      case 'todo': {
        const d = op.estado;
        if (!d || !Array.isArray(d.semanas) || !d.semanas.length) return false;
        E.semanas = d.semanas.map(s => ({ numero: num(s.numero), inicio: String(s.inicio), fin: String(s.fin), titulo: '', tarifaHijo: tarifaValida(s.tarifaHijo), reparto: limpiarReparto(s.reparto), filas: (s.filas || []).map(limpiarFila) }));
        E.ajustes = { ...(d.ajustes || {}) }; E.telefonos = { ...(d.telefonos || {}) };
        E.fichas = {}; Object.entries(d.fichas || {}).forEach(([n, f]) => { const x = limpiarFicha(f || {}); if (Object.keys(x).length) E.fichas[String(n).slice(0, 60)] = x; });
        E.lotes = (d.lotes || []).map(limpiarLote).filter(l => l.id && l.nombre);
        E.cosechas = (d.cosechas || []).map(limpiarCosecha).filter(c => c.id && c.fecha);
        E.ventas = (d.ventas || []).map(limpiarVenta).filter(v => v.id && v.fecha);
        E.insumos = (d.insumos || []).map(limpiarInsumo).filter(x => x.id && x.nombre);
        E.compras = (d.compras || []).map(limpiarCompra).filter(x => x.id && x.fecha);
        E.bitacora = (d.bitacora || []).map(limpiarBitacora).filter(x => x.id && x.fecha);
        E.ciclos = (d.ciclos || []).map(limpiarCiclo).filter(x => x.id && x.inicio);
        E.gastos = (d.gastos || []).map(limpiarGasto).filter(x => x.id && x.fecha);
        E.contratos = (d.contratos || []).map(limpiarContrato).filter(x => x.id && x.cliente);
        E.movimientos = []; (d.movimientos || []).forEach(m => aplicarOp(E, { t: 'mov', mov: m }));
        E.vacTomadas = { ...(d.vacTomadas || {}) }; E.ajusteAguinaldo = { ...(d.ajusteAguinaldo || {}) };
        return true;
      }
    }
    return false;
  }
  g.Operaciones = { aplicarOp, permitido, semanaVacia: vacia };
})(typeof window !== 'undefined' ? window : globalThis);
