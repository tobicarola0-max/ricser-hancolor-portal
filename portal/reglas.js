/* Reglas del negocio. Son funciones puras sobre un conjunto de datos (db): no saben de dónde salen ni dónde se guardan.
   · En el servidor corren de verdad: validan, cambian los datos y dejan registrado qué pasó (servidor/acciones.ts los guarda).
   · En el navegador solo se usan para consultar: las acciones se le piden al servidor (portal/almacen.js).
   Al cliente no se le manda mail: Coordinación le escribe por WhatsApp. A HanColor se le manda mail y se le puede avisar al
   grupo de WhatsApp teniendo en cuenta el horario de China.
   No existe ninguna función para borrar casos, mensajes, archivos ni historial. */
import { U } from './util.js';
import { Catalogo } from './catalogo.js';

export const dbVacia = () => ({ usuarios: [], clientes: [], contactos: [], razones: [], equipos: [], casos: [], cobros: [], consultas: [], comunicaciones: [], novedades: [], stock: [], reposiciones: [], consultasTec: [], respuestasTec: [], auditoria: [], contadores: { caso: 0, pedido: 0, presupuesto: 0 } });

/* entorno.ahora: reloj (para cargar historia) · entorno.nuevoId · entorno.sitio: dirección pública del portal */
export function crearReglas(db, entorno = {}) {
  const oyentes = [];
  const suscribir = f => oyentes.push(f);
  let version = 0;
  const emitir = () => { version++; oyentes.forEach(f => f()); };
  const ahora = entorno.ahora || (() => U.iso(new Date()));
  const instante = () => U.aFecha(ahora()).getTime();
  const nuevoId = entorno.nuevoId || (() => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Math.random().toString(36).slice(2)));
  const error = (msg, extra) => Object.assign({ error: msg }, extra);

  /* ---------- Consultas ---------- */
  const por = lista => id => db[lista].find(x => x.id === id);
  const cliente = por('clientes'), contacto = por('contactos'), equipo = por('equipos'), caso = por('casos'), usuario = por('usuarios'), razon = por('razones');
  const de = (lista, campo) => id => db[lista].filter(x => x[campo] === id);
  const contactosDe = de('contactos', 'clienteId'), razonesDe = de('razones', 'clienteId'), equiposDe = de('equipos', 'clienteId');
  const casosDe = de('casos', 'clienteId'), casosEquipo = de('casos', 'equipoId'), cobrosEquipo = de('cobros', 'equipoId'), cobrosCaso = de('cobros', 'casoId');
  /* Para elegir, solo cuentas activas. usuario(id) encuentra a todos: el historial nombra también a quien ya no está */
  const coordinadores = () => db.usuarios.filter(u => u.rol === 'Coordinación' && u.activo !== false);
  const tecnicos = () => db.usuarios.filter(u => u.rol === 'Técnico' && u.activo !== false);
  const tecnicosDe = coordId => tecnicos().filter(t => t.coordinadorId === coordId);
  const nombreTecnico = id => (usuario(id) || {}).nombre || '';
  /* Un contacto entra al portal si tiene una cuenta activa */
  const conAcceso = p => !!p && !!p.cuentaId && (usuario(p.cuentaId) || {}).activo !== false;
  const auditoria = filtro => db.auditoria.filter(filtro || (() => true)).slice().sort((a, b) => b.fecha.localeCompare(a.fecha));

  /* ---------- Mini CRM: clientes prioridad y normales ---------- */
  const CLASIFICACION = { prioridad: 'Prioridad', normal: 'Normal' };
  const esPrioridad = x => { if (!x) return false; const id = typeof x === 'string' ? x : x.clienteId || x.id; return (cliente(id) || {}).clasificacion === 'prioridad'; };
  const ultimoContacto = clienteId => { const c = cliente(clienteId), a = auditoria(x => x.clienteId === clienteId)[0]; return [(c && c.ultimo) || '', a ? a.fecha : ''].sort().pop(); };

  /* ---------- Tipos y estados ---------- */
  const TIPOS = {
    repuesto: { nombre: 'Repuesto / garantía', corto: 'Repuesto' },
    remoto: { nombre: 'Soporte remoto', corto: 'Remoto' },
    visita: { nombre: 'Visita técnica', corto: 'Visita' },
    insumos: { nombre: 'Pedido de insumos', corto: 'Insumos' },
    taller: { nombre: 'Servicio en taller', corto: 'Taller' },
  };
  const SUBTIPOS = ['Migración de datos', 'Calibración', 'Capacitación', 'Consulta previa descontable de la visita'];
  const ESTADO_EQUIPO = { detenido: { nombre: 'Detenido', prioridad: 'alta', ayuda: 'No se puede producir' }, 'con-fallas': { nombre: 'Con fallas', prioridad: 'media', ayuda: 'Produce con problemas' }, preventivo: { nombre: 'Preventivo', prioridad: 'baja', ayuda: 'Funciona, es mantenimiento' } };
  const PRIORIDADES = { alta: 'Alta', media: 'Media', baja: 'Baja' };
  const PIEZAS = ['Cabezal de impresión', 'Damper', 'Bomba de tinta', 'Capping', 'Wiper de limpieza', 'Filtro de tinta', 'Cuchilla de corte', 'Placa principal', 'Sensor de encoder', 'Motor de carro', 'Fuente de alimentación', 'Lámpara UV LED', 'Tubo láser'];
  /* Las que el cliente puede cambiar por su cuenta: son las únicas que pide desde el portal. TODO: confirmar con Ricser */
  const PIEZAS_CLIENTE = ['Damper', 'Capping', 'Wiper de limpieza', 'Filtro de tinta', 'Cuchilla de corte'];
  const FRANJAS = { manana: 'Mañana (9 a 12)', mediodia: 'Mediodía (12 a 15)', tarde: 'Tarde (15 a 18)' };
  /* Plazo objetivo para resolver, en días corridos. TODO: validar con Ricser */
  const PLAZOS = { remoto: 3, visita: 7, visitaAlta: 2, repuesto: 20, insumos: 5, taller: 10 };
  const plazoDe = c => (c.tipo === 'visita' && c.prioridad === 'alta' ? PLAZOS.visitaAlta : PLAZOS[c.tipo]);
  const ESTADOS = {
    repuesto: { nuevo: ['Recibido', 'acento'], revision: ['En revisión', 'info'], fabrica: ['En HanColor', 'aviso'], aprobado: ['Aprobada por HanColor', 'ok'], rechazado: ['Rechazada por HanColor', 'peligro'], despachado: ['Pieza despachada', 'info'], recibido: ['Pieza recibida', 'ok'], cerrado: ['Cerrado', 'neutro'] },
    remoto: { nuevo: ['Sin horario', 'acento'], agendado: ['Horario asignado', 'info'], realizado: ['Realizado', 'ok'], cerrado: ['Cerrado', 'neutro'] },
    visita: { nuevo: ['Sin asignar', 'acento'], asignada: ['Asignada', 'info'], en_sitio: ['Técnico en sitio', 'aviso'], informada: ['Cierre técnico', 'ok'], cerrado: ['Cerrado', 'neutro'] },
    insumos: { nuevo: ['Recibido', 'acento'], preparacion: ['En preparación', 'info'], despachado: ['Despachado', 'info'], entregado: ['Entregado', 'ok'], cerrado: ['Cerrado', 'neutro'] },
    taller: { ingresado: ['Ingresado al taller', 'acento'], diagnostico: ['En diagnóstico', 'info'], presupuesto: ['Esperando aprobación', 'aviso'], repuesto: ['Esperando repuesto', 'aviso'], reparacion: ['En reparación', 'info'], prueba: ['En prueba', 'info'], listo: ['Listo para retirar', 'ok'], entregado: ['Entregado', 'ok'], cerrado: ['Cerrado', 'neutro'] },
  };
  const COMPLETA = { repuesto: 'recibido', remoto: 'realizado', visita: 'informada', insumos: 'entregado', taller: 'entregado' };
  /* Falso en un caso cerrado antes de terminar (anulado, duplicado, garantía rechazada sin envío) */
  const completado = c => c.hitos.some(h => h.estado === COMPLETA[c.tipo]);
  const estadoInfo = c => { const [texto, tono] = ESTADOS[c.tipo][c.estado]; return { texto, tono }; };
  const abierto = c => c.estado !== 'cerrado';
  const FLUJOS = { remoto: ['nuevo', 'agendado', 'realizado', 'cerrado'], visita: ['nuevo', 'asignada', 'en_sitio', 'informada', 'cerrado'], insumos: ['nuevo', 'preparacion', 'despachado', 'entregado', 'cerrado'] };
  const flujo = c => {
    /* Presupuesto y espera de repuesto aparecen solo si ese equipo pasó por ahí */
    if (c.tipo === 'taller') return ['ingresado', 'diagnostico', ...['presupuesto', 'repuesto'].filter(k => c.estado === k || c.hitos.some(h => h.estado === k)), 'reparacion', 'prueba', 'listo', 'entregado', 'cerrado'];
    if (c.tipo !== 'repuesto') return FLUJOS[c.tipo];
    if (c.cobertura === 'cargo') return ['nuevo', 'revision', 'despachado', 'recibido', 'cerrado'];
    return ['nuevo', 'revision', 'fabrica', c.estado === 'rechazado' || (c.fabrica && c.fabrica.resolucion === 'rechazada') ? 'rechazado' : 'aprobado', 'despachado', 'recibido', 'cerrado'];
  };

  /* ---------- Qué necesita atención y en qué orden ---------- */
  const ultimoDelCliente = c => { const l = c.mensajes.filter(m => m.canal === 'cliente'); const m = l[l.length - 1]; return m && m.rol === 'Cliente' ? m : null; };
  const pendienteRespuesta = c => abierto(c) && !!ultimoDelCliente(c);
  const PARA_CERRAR = ['recibido', 'realizado', 'informada', 'entregado'];
  /* El técnico terminó el trabajo del taller y Coordinación todavía no lo revisó */
  const cierrePendiente = c => c.tipo === 'taller' && !!c.taller && !!c.taller.cierreTecnico && ['diagnostico', 'presupuesto', 'repuesto', 'reparacion', 'prueba'].includes(c.estado);
  const GRUPOS = [['atender', 'Para atender'], ['curso', 'En curso'], ['espera', 'Esperando fábrica, envío o cliente'], ['resuelto', 'Cerrados']];
  const grupo = c => (!abierto(c) ? 'resuelto'
    : pendienteRespuesta(c) || ['nuevo', 'rechazado', 'ingresado'].includes(c.estado) || PARA_CERRAR.includes(c.estado) || cierrePendiente(c) ? 'atender'
      : ['revision', 'preparacion', 'asignada', 'agendado', 'en_sitio', 'diagnostico', 'reparacion', 'prueba'].includes(c.estado) ? 'curso' : 'espera');
  function motivo(c) {
    if (pendienteRespuesta(c)) return { texto: 'Mensaje del cliente sin responder', accion: 'Responder' };
    if (c.estado === 'nuevo') return {
      repuesto: { texto: 'Repuesto nuevo: revisar y derivar', accion: 'Revisar' },
      visita: { texto: c.equipoId ? 'Visita sin asignar' : 'Visita sin asignar: falta elegir el equipo', accion: 'Asignar' },
      remoto: { texto: 'Soporte remoto sin horario', accion: 'Dar horario' },
      insumos: { texto: 'Pedido de insumos nuevo', accion: 'Preparar' },
    }[c.tipo];
    if (c.estado === 'ingresado') return { texto: 'Equipo en el taller: asignar técnico y diagnosticar', accion: 'Asignar' };
    if (c.estado === 'rechazado') return { texto: 'HanColor rechazó la garantía: definir con el cliente', accion: 'Definir' };
    if (c.estado === 'informada' || (c.tipo === 'remoto' && c.estado === 'realizado')) return { texto: 'Cierre técnico: falta la devolución al cliente', accion: 'Devolver' };
    if (cierrePendiente(c)) return { texto: `${c.taller.cierreTecnico.quien} terminó el trabajo: revisar y avisar al cliente`, accion: 'Revisar' };
    if (PARA_CERRAR.includes(c.estado)) return { texto: 'Terminado: falta cerrar el caso', accion: 'Cerrar' };
    return { texto: estadoInfo(c).texto, accion: 'Abrir' };
  }
  const PESO = { alta: 0, media: 1, baja: 2 };
  const porUrgencia = (a, b) => PESO[a.prioridad] - PESO[b.prioridad] || (a.turno || a.creado).localeCompare(b.turno || b.creado);
  const esperaDesde = c => { const m = ultimoDelCliente(c); return m ? m.fecha : c.hitos.length ? c.hitos[c.hitos.length - 1].fecha : c.creado; };
  /* Para atender: clientes prioridad arriba; después la urgencia y quién espera hace más */
  const porImportancia = (a, b) => Number(esPrioridad(b)) - Number(esPrioridad(a)) || PESO[a.prioridad] - PESO[b.prioridad] || esperaDesde(a).localeCompare(esperaDesde(b));
  const titulo = c => (c.tipo === 'repuesto' ? c.pieza : c.tipo === 'remoto' ? c.subtipo : c.tipo === 'visita' ? (c.estadoEquipo === 'preventivo' ? 'Servicio preventivo' : `Equipo ${ESTADO_EQUIPO[c.estadoEquipo].nombre.toLowerCase()}`) : c.tipo === 'taller' ? (c.cobertura === 'garantia' ? 'Reparación en garantía' : 'Reparación con cargo') : U.plural(c.items.length, 'ítem', 'ítems'));
  const garantiaVigente = e => e.garantiaHasta && e.garantiaHasta >= ahora().slice(0, 10);
  const historialPiezas = equipoId => casosEquipo(equipoId).filter(c => c.tipo === 'repuesto' && c.cobertura === 'garantia' && ['recibido', 'cerrado'].includes(c.estado) && c.envio && c.envio.recibido)
    .sort((a, b) => b.envio.recibido.localeCompare(a.envio.recibido));

  /* Importancia de lo que llegó fuera de horario: prioridad del cliente + urgencia del caso */
  const PUNTOS = { alta: 2, media: 1, baja: 0 };
  function importancia(clienteId, urgencia) {
    const prio = esPrioridad(clienteId), puntos = (prio ? 2 : 0) + PUNTOS[urgencia || 'baja'];
    return { puntos, nivel: puntos >= 3 ? 'alta' : puntos === 2 ? 'media' : 'baja', motivos: [prio ? 'Cliente prioridad' : 'Cliente normal', urgencia ? `urgencia ${PRIORIDADES[urgencia].toLowerCase()}` : 'consulta sin urgencia'] };
  }

  /* ---------- Auditoría, novedades y comunicaciones ---------- */
  const CANALES = { cliente: 'Con el cliente', interno: 'Nota interna', fabrica: 'Con HanColor' };
  const log = (actor, accion, detalle, ref = {}) => {
    db.auditoria.push(Object.freeze({ id: nuevoId('a'), fecha: ahora(), quien: actor.nombre, rol: actor.rol, accion, detalle,
      casoId: ref.casoId || null, clienteId: ref.clienteId || null, equipoId: ref.equipoId || null }));
  };
  const refC = c => ({ casoId: c.id, clienteId: c.clienteId, equipoId: c.equipoId });
  /* Los mails van a las cuentas activas de HanColor. Nacen pendientes: el servidor los manda y anota cómo salieron */
  const mailFabrica = () => db.usuarios.filter(u => u.rol === 'Fábrica' && u.activo !== false && u.mail).map(u => u.mail).join(', ');
  const comunicar = o => {
    const w = Object.assign({ id: nuevoId('w'), fecha: ahora(), leido: false, estado: o.canal === 'mail' ? 'pendiente' : 'enviado' }, o);
    db.comunicaciones.push(w);
    return w;
  };
  /* A la fábrica solo con número de caso: nunca con datos del cliente */
  const avisarFabrica = (c, asunto, cuerpo, actor) => comunicar({ canal: 'mail', para: 'fabrica', destinatario: mailFabrica(), asunto: `${asunto} · ${c.numero}`, cuerpo: `${cuerpo}\n\nIngresá al portal de fábrica y buscá el caso ${c.numero}.`, casoId: c.id, quien: actor ? actor.nombre : 'Automático' });
  const novedad = (c, texto) => db.novedades.push({ id: nuevoId('n'), fecha: ahora(), casoId: c.id, clienteId: c.clienteId, coordinadorId: c.coordinadorId, texto: (esPrioridad(c) ? 'Cliente prioridad · ' : '') + texto, leido: false });
  /* Un cambio que el cliente tiene que saber queda marcado hasta que Coordinación le escribe por WhatsApp */
  const AVISAR_EN = ['asignada', 'agendado', 'despachado', 'presupuesto', 'listo'];
  const pedirAvisoCliente = c => { c.avisoCliente = { desde: ahora(), motivo: vistaCliente(c).estadoTexto }; };

  const pasarA = (c, estado, actor, detalle) => {
    const antes = estadoInfo(c).texto;
    c.estado = estado;
    c.hitos.push({ estado, fecha: ahora(), quien: actor.nombre, rol: actor.rol });
    log(actor, 'Cambió el estado', `${antes} → ${estadoInfo(c).texto}${detalle ? ' · ' + detalle : ''}`, refC(c));
    if (AVISAR_EN.includes(estado)) pedirAvisoCliente(c);
  };
  const exigir = (c, estados) => (!c ? 'No encontramos el caso.' : !estados.includes(c.estado) ? `El caso está en "${estadoInfo(c).texto}" y no admite esta acción.` : '');

  /* ---------- Privacidad hacia HanColor ---------- */
  const plano = s => ' ' + U.norm(s).replace(/[^a-z0-9@]+/g, ' ').trim() + ' ';
  const CATEGORIAS = { empresa: 'Nombre del cliente y razones sociales', contacto: 'Contactos: nombres, teléfonos y mails', direccion: 'Direcciones y localidades', dinero: 'Precios, costos y cobros' };
  function revisarPrivacidad(texto, clienteId) {
    const t = plano(texto), hallazgos = [];
    const buscar = (categoria, valor) => { const v = plano(valor || '').trim(); if (v.length >= 4 && t.includes(' ' + v + ' ')) hallazgos.push({ categoria, valor }); };
    const cl = cliente(clienteId);
    if (cl) {
      buscar('empresa', cl.nombre);
      razonesDe(clienteId).forEach(r => {
        buscar('empresa', r.nombre);
        buscar('empresa', r.nombre.replace(/\s*(S\.A\.S\.|S\.R\.L\.|S\.A\.|\(unipersonal\))\s*$/i, ''));
        if (U.digitos(texto).includes(U.digitos(r.cuit))) hallazgos.push({ categoria: 'empresa', valor: r.cuit });
      });
      buscar('direccion', cl.localidad);
      contactosDe(clienteId).forEach(p => {
        buscar('contacto', p.nombre);
        p.nombre.split(/\s+/).forEach(parte => buscar('contacto', parte));
        buscar('contacto', p.mail);
        const tel = U.digitos(p.telefono).slice(-7);
        if (tel.length === 7 && (String(texto).match(/[\d][\d\s.-]{5,}\d/g) || []).some(m => U.digitos(m).endsWith(tel))) hallazgos.push({ categoria: 'contacto', valor: p.telefono });
      });
      equiposDe(clienteId).forEach(e => {
        buscar('direccion', e.direccion);
        buscar('direccion', e.localidad);
        buscar('direccion', e.direccion.replace(/^(Av\.|Bv\.|Calle|Carril)\s+/i, '').replace(/\s+(km\s*)?[\d.,]+$/i, ''));
      });
    }
    const mail = String(texto).match(/\S+@\S+\.\w+/);
    if (mail) hallazgos.push({ categoria: 'contacto', valor: mail[0] });
    const tel = String(texto).match(/\b\d{3,4}[\s-]\d{3}[\s-]\d{4}\b|\b\d{3,4}\s\d{3}-\d{4}\b|\b15[\s-]?\d{4}[\s-]?\d{4}\b/);
    if (tel) hallazgos.push({ categoria: 'contacto', valor: tel[0] });
    const dinero = String(texto).match(/(US\$|U\$S|\bUSD\b|\bARS\b|\$\s?\d)[\s\d.,]*/i);
    if (dinero) hallazgos.push({ categoria: 'dinero', valor: dinero[0].trim() });
    return hallazgos.filter((h, i) => hallazgos.findIndex(x => U.norm(x.valor) === U.norm(h.valor)) === i);
  }
  const frasePrivacidad = h => `El texto incluye datos que HanColor no puede ver: ${h.map(x => `"${x.valor}"`).join(', ')}. Sacalos para continuar.`;

  /* Lo único que existe para la fábrica. La vista de HanColor consume estas copias y nunca los casos originales. */
  const ESTADO_FABRICA = { fabrica: ['Esperando tu respuesta', 'acento'], aprobado: ['Aprobada · falta despachar', 'aviso'], rechazado: ['Rechazada', 'peligro'], despachado: ['Despachada', 'info'], recibido: ['Pieza recibida', 'ok'], cerrado: ['Finalizado', 'neutro'] };
  function vistaFabrica(c) {
    if (!c || !c.fabrica) return null;
    const e = equipo(c.equipoId);
    /* Si la rechazó, para la fábrica sigue rechazada aunque Ricser después envíe la pieza por su cuenta */
    const clave = c.fabrica.resolucion === 'rechazada' ? 'rechazado' : ESTADO_FABRICA[c.estado] ? c.estado : 'cerrado';
    const [estadoTexto, tono] = ESTADO_FABRICA[clave];
    return {
      numero: c.numero, estado: clave, estadoTexto, tono, derivado: c.fabrica.derivado,
      modelo: e.modelo, foto: (Catalogo.de(e) || {}).id || '', serie: e.serie, lote: e.lote, pieza: c.pieza, descripcion: c.fabrica.descripcion,
      resolucion: c.fabrica.resolucion, respuesta: c.fabrica.respuesta, respondido: c.fabrica.respondido,
      envio: c.envio && c.envio.origen === 'HanColor' ? { guia: c.envio.guia, transportista: c.envio.transportista, despachado: c.envio.despachado, eta: c.envio.eta, recibido: c.envio.recibido } : null,
      adjuntos: c.adjuntos.filter(a => a.fabrica && a.tipo !== 'pdf').map((a, i) => ({ id: a.id, tipo: a.tipo, url: a.url, tamano: a.tamano, fecha: a.fecha,
        nombre: `${c.numero}_evidencia-${i + 1}.${a.tipo === 'video' ? 'mp4' : 'jpg'}` })),
      mensajes: c.mensajes.filter(m => m.canal === 'fabrica').map(m => ({ id: m.id, fecha: m.fecha, texto: m.texto, autor: m.rol === 'Fábrica' ? 'HanColor' : 'Ricser', rol: m.rol === 'Fábrica' ? 'Fábrica' : 'Coordinación' })),
    };
  }
  /* HanColor recibe de la base la lista ya armada (db.reclamos): sus datos no pasan por los casos */
  const listaFabrica = () => (db.reclamos || db.casos.filter(c => c.fabrica).map(vistaFabrica)).slice().sort((a, b) => b.derivado.localeCompare(a.derivado));

  /* Prueba real sobre lo que se le entrega a la fábrica: busca en cada texto los datos de ese cliente. */
  function verificarVistaFabrica(c) {
    const v = vistaFabrica(c);
    const textos = [v.modelo, v.serie, v.lote, v.pieza, v.descripcion, v.respuesta].concat(v.mensajes.map(m => m.texto), v.adjuntos.map(a => a.nombre));
    const h = textos.flatMap(t => revisarPrivacidad(t, c.clienteId));
    return Object.entries(CATEGORIAS).map(([k, nombre]) => ({ nombre, ok: !h.some(x => x.categoria === k), valores: h.filter(x => x.categoria === k).map(x => x.valor) }));
  }

  /* ---------- Facturación: una cuenta, varias razones sociales ---------- */
  const razonPrincipal = clienteId => razonesDe(clienteId).find(r => r.principal) || razonesDe(clienteId)[0] || null;
  const razonDeCaso = c => razon(c.razonId) || (c.equipoId && razon(equipo(c.equipoId).razonId)) || razonPrincipal(c.clienteId);

  /* ---------- Dónde está cada pedido ----------
     La posición de un envío se ESTIMA con la fecha de despacho y la de llegada: no es el rastreo del transportista. */
  function avanceEnvio(envio, diasPorDefecto) {
    const ini = U.aFecha(envio.despachado);
    const fin = envio.eta ? U.aFecha(envio.eta + 'T18:00:00') : new Date(ini.getTime() + diasPorDefecto * 864e5);
    const f = (Date.now() - ini) / Math.max(864e5, fin - ini);
    return { f: Math.min(0.95, Math.max(0.06, f)), demorado: f > 1 };
  }
  const tramoAereo = (f, destino) => (f < 0.7 ? 'En vuelo hacia Argentina' : f < 0.88 ? 'En aduana, Ezeiza' : `En reparto hacia ${destino}`);
  /* Para el cliente un envío tiene tres tramos: aceptado, despacho y recorrido hasta el equipo */
  function tramoEnvio(c) {
    if (c.envio && c.envio.etapa) return c.envio.etapa; // al cliente le llega calculada por la base, sin decir de dónde sale la pieza
    if (!c.envio || !c.envio.despachado) return { tramo: 0, p: 0, demorado: false };
    if (c.envio.recibido) return { tramo: 3, p: 1, demorado: false };
    const a = avanceEnvio(c.envio, c.envio.origen === 'HanColor' ? 12 : 3), corte = c.envio.origen === 'HanColor' ? 0.75 : 0.3;
    return a.f < corte ? { tramo: 1, p: 0, demorado: a.demorado } : { tramo: 2, p: Math.min(0.92, Math.max(0.08, (a.f - corte) / (1 - corte))), demorado: a.demorado };
  }

  /* Copia para el portal del cliente: sin notas internas, costos, observaciones de campo, mensajes con la fábrica
     ni pasos internos. En repuestos solo hay tres estados: aceptado, despacho y recorrido hasta el equipo. */
  function vistaCliente(c) {
    const e = c.equipoId ? equipo(c.equipoId) : null, destino = e ? e.localidad : cliente(c.clienteId).localidad;
    let pasos, actual, estadoTexto, envioTramo = null, tono = 'info';
    if (c.tipo === 'repuesto') {
      envioTramo = tramoEnvio(c);
      pasos = ['Aceptado', 'Despacho', `Recorrido hasta ${destino}`];
      actual = Math.min(2, envioTramo.tramo);
      estadoTexto = ['Aceptado', 'Despachado', `En camino a ${destino}`, `Entregado en ${destino}`][envioTramo.tramo];
    } else if (c.tipo === 'remoto') { pasos = ['Recibido', 'Horario confirmado', 'Realizado']; actual = { nuevo: 0, agendado: 1, realizado: 2, cerrado: 2 }[c.estado]; }
    else if (c.tipo === 'visita') { pasos = ['Recibido', 'Programada', 'Técnico en tu planta', 'Realizada']; actual = { nuevo: 0, asignada: 1, en_sitio: 2, informada: 3, cerrado: 3 }[c.estado]; }
    else if (c.tipo === 'taller') {
      pasos = ['Ingresado al taller', 'Diagnóstico', 'En reparación', 'Listo para retirar', 'Entregado'];
      actual = { ingresado: 0, diagnostico: 1, presupuesto: 1, repuesto: 2, reparacion: 2, prueba: 2, listo: 3, entregado: 4, cerrado: 4 }[c.estado];
      estadoTexto = { presupuesto: 'Esperando tu aprobación', repuesto: 'Esperando un repuesto', prueba: 'En prueba final' }[c.estado] || '';
      if (c.estado === 'presupuesto') tono = 'aviso';
    } else { pasos = ['Recibido', 'Preparando', 'En camino', 'Entregado']; actual = { nuevo: 0, preparacion: 1, despachado: 2, entregado: 3, cerrado: 3 }[c.estado]; }
    const finalizado = c.estado === 'cerrado', completo = completado(c);
    if (finalizado && !completo) { pasos = [c.tipo === 'repuesto' ? 'Aceptado' : 'Recibido', 'Cerrado']; actual = 1; estadoTexto = ''; }
    if (!estadoTexto) estadoTexto = pasos[actual];
    if (finalizado) { estadoTexto = 'Finalizado'; tono = 'neutro'; }
    else if (c.tipo === 'repuesto' ? envioTramo.tramo === 3 : actual === pasos.length - 1 || c.estado === 'listo') tono = 'ok';
    else if (actual === 0) tono = 'acento';
    return {
      numero: c.numero, tipo: c.tipo, tipoNombre: TIPOS[c.tipo].nombre, titulo: c.tipo === 'taller' ? 'Reparación en el taller' : titulo(c), creado: c.creado, cerrado: c.cerrado, contactoId: c.contactoId,
      pidio: (contacto(c.contactoId) || {}).nombre, estadoTexto, tono, pasos, actual, finalizado, completado: completo, envioTramo, estado: c.estado, destino,
      equipoId: c.equipoId, equipo: e ? { modelo: e.modelo, serie: e.serie, direccion: e.direccion, localidad: e.localidad, foto: (Catalogo.de(e) || {}).id || '' } : null,
      subtipo: c.subtipo, estadoEquipo: c.estadoEquipo ? ESTADO_EQUIPO[c.estadoEquipo].nombre : '', items: c.items.map(i => Object.assign({}, i)), pieza: c.pieza, descripcion: c.descripcion,
      taller: c.taller ? { ingreso: c.taller.ingreso, prometido: c.taller.prometido, accesorios: c.taller.accesorios.concat(c.taller.otros || []), presupuesto: c.taller.presupuesto ? c.taller.presupuesto.respuesta : '', reparo: reparadores(c).join(' y '), sinReparar: c.taller.sinReparar, retirado: c.taller.retiro ? c.taller.retiro.fecha : '' } : null,
      turno: c.turno, tecnico: nombreTecnico(c.tecnicoId), resolucion: c.resolucion, factura: (razonDeCaso(c) || {}).nombre || '',
      contactoHorario: c.contactoHorario ? { franjas: c.contactoHorario.franjas.map(f => FRANJAS[f]), nota: c.contactoHorario.nota } : null,
      envio: c.envio ? { pedido: c.envio.pedido, guia: c.envio.guia, transportista: c.envio.transportista, despachado: c.envio.despachado, eta: c.envio.eta, recibido: c.envio.recibido } : null,
      mensajes: c.mensajes.filter(m => m.canal === 'cliente'), adjuntos: c.adjuntos.filter(a => a.cliente),
    };
  }

  /* Recorrido que ve el cliente (camión). Recibe una copia de vistaCliente(). publico: sin nombres ni direcciones */
  function recorridoCliente(v, o = {}) {
    const pub = !!o.publico, cuando = v.turno ? `${U.dia(v.turno)} a las ${U.hora(v.turno)}` : '';
    const cerradoAntes = v.finalizado && !v.completado;
    /* Sin ingresar no se muestra ni la localidad: solo "tu equipo" */
    const dest = pub ? 'tu equipo' : v.destino, sinLugar = t => (pub && v.destino ? String(t).split(v.destino).join('tu equipo') : t);
    let medio = 'camion', lugares, pos = v.actual, donde, nota = '', datos;
    if (v.tipo === 'repuesto') {
      const t = v.envioTramo;
      lugares = ['Ricser', v.envio && v.envio.despachado ? `Salió el ${U.fecha(v.envio.despachado)}` : 'Sale el repuesto', 'Donde está tu equipo'];
      pos = cerradoAntes ? 1 : t.tramo === 2 ? 1 + t.p : Math.min(2, t.tramo);
      donde = cerradoAntes ? 'Pedido cerrado' : ['Estamos gestionando tu repuesto', 'Despachado, en tránsito', `En camino a ${dest}`, `Entregado en ${dest}`][t.tramo];
      if (t.tramo === 1 || t.tramo === 2) nota = t.demorado ? 'Pasó la fecha estimada. Coordinación lo está siguiendo.' : 'Posición estimada según la fecha de despacho y la de llegada.';
      datos = [['Repuesto', v.pieza], ['Guía', (v.envio && v.envio.guia) || 'Todavía sin despachar'], ['Transportista', (v.envio && v.envio.transportista) || 'A confirmar'],
        v.envio && v.envio.recibido ? ['Entregado', U.fecha(v.envio.recibido)] : ['Llegada estimada', v.envio && v.envio.eta ? U.fecha(v.envio.eta) : 'A confirmar']];
    } else if (v.tipo === 'visita') {
      lugares = ['Tu pedido', cuando || 'Agenda', pub ? 'Tu planta' : v.destino, 'Informe'];
      donde = cerradoAntes ? 'Pedido cerrado' : v.completado ? 'Visita realizada'
        : { nuevo: 'Estamos asignando técnico y fecha', asignada: pub ? `Visita programada para el ${cuando}` : `${v.tecnico} va el ${cuando}`, en_sitio: pub ? 'El técnico está en la planta' : `${v.tecnico} está en tu planta` }[v.estado] || v.estadoTexto;
      datos = [['Servicio', v.estadoEquipo === 'Preventivo' ? 'Preventivo' : 'Falla en el equipo'], ['Fecha y hora', v.turno ? U.fechaHora(v.turno) : 'A confirmar'], !pub && ['Técnico', v.tecnico || 'A confirmar']].filter(Boolean);
    } else if (v.tipo === 'remoto') {
      medio = 'remoto';
      lugares = ['Tu pedido', cuando || 'Agenda', 'Conexión remota'];
      donde = cerradoAntes ? 'Pedido cerrado' : v.completado ? 'Sesión realizada' : v.estado === 'agendado' ? `Conexión el ${cuando}` : 'Coordinación te va a confirmar el horario';
      datos = [['Tipo de soporte', v.subtipo], ['Fecha y hora', v.turno ? U.fechaHora(v.turno) : 'A confirmar'], !pub && ['Técnico', v.tecnico || 'A confirmar']].filter(Boolean);
    } else if (v.tipo === 'taller') {
      const t = v.taller;
      medio = 'taller';
      lugares = [`Entró el ${U.fecha(t.ingreso)}`, 'Revisión técnica', 'Taller de Ricser', t.prometido ? `Estimado: ${U.fecha(t.prometido)}` : 'Fecha a confirmar', t.retirado ? `El ${U.fecha(t.retirado)}` : 'Retiro en el taller'];
      donde = cerradoAntes ? 'Ingreso anulado' : v.completado ? 'Retirado del taller' : { ingresado: 'Tu equipo ya está en el taller', diagnostico: 'Un técnico lo está revisando', presupuesto: 'Esperando tu aprobación del presupuesto', repuesto: 'Esperando un repuesto para seguir', reparacion: 'En reparación', prueba: 'En prueba final antes de entregarlo', listo: t.sinReparar ? 'Listo para retirar, sin reparar' : 'Ya podés pasar a retirarlo' }[v.estado];
      if (v.estado === 'listo') nota = `Retiro en el taller, ${U.HORARIO.texto}.`;
      else if (!v.completado && !cerradoAntes && t.prometido && t.prometido < ahora().slice(0, 10)) nota = 'Pasó la fecha estimada. Coordinación te va a confirmar la nueva.';
      datos = [['Equipo', v.equipo ? v.equipo.modelo : ''], ['Ingresó', U.fecha(t.ingreso)], v.completado ? ['Retirado', U.fecha(t.retirado)] : ['Entrega estimada', t.prometido ? U.fecha(t.prometido) : 'A confirmar']];
    } else {
      lugares = ['Tu pedido', 'Depósito Ricser', 'En ruta', v.destino];
      donde = v.completado ? `Entregado en ${v.destino}` : v.estadoTexto;
      datos = [['Pedido', v.envio ? v.envio.pedido : ''], ['Guía', (v.envio && v.envio.guia) || 'Todavía sin despachar']];
    }
    return { numero: v.numero, titulo: v.titulo, tipoNombre: v.tipoNombre, equipo: v.equipo ? (pub ? { modelo: v.equipo.modelo, foto: v.equipo.foto } : v.equipo) : null, medio, arco: false,
      pasos: v.pasos.map((n, i) => ({ nombre: sinLugar(n), lugar: cerradoAntes ? '' : lugares[i] || '' })), actual: v.actual, pos,
      terminado: v.completado || v.finalizado, malo: false, donde, nota, datos, estadoTexto: sinLugar(v.estadoTexto), tono: v.tono, publico: pub };
  }

  /* Recorrido completo para Ricser: con fábrica, vuelo y aduana */
  function recorridoInterno(c) {
    const e = c.equipoId ? equipo(c.equipoId) : null, destino = e ? e.localidad : cliente(c.clienteId).localidad, info = estadoInfo(c);
    const garantia = c.tipo === 'repuesto' && c.cobertura !== 'cargo', rechazada = c.estado === 'rechazado' || (c.fabrica && c.fabrica.resolucion === 'rechazada');
    let pasos, actual, medio = 'camion';
    if (c.tipo === 'repuesto' && garantia && !(rechazada && c.envio)) { medio = 'avion'; pasos = [['Recibido', 'Pedido'], ['En revisión', 'Ricser'], [rechazada ? 'Rechazada' : 'Aprobado', 'Fábrica HanColor'], ['En camino', 'Vuelo y aduana'], ['Entregado', destino]]; actual = { nuevo: 0, revision: 1, fabrica: 1, aprobado: 2, rechazado: 2, despachado: 3, recibido: 4, cerrado: 4 }[c.estado]; }
    else if (c.tipo === 'repuesto') { pasos = [['Recibido', 'Pedido'], ['En revisión', 'Ricser'], ['En camino', 'En ruta'], ['Entregado', destino]]; actual = { nuevo: 0, revision: 1, rechazado: 1, despachado: 2, recibido: 3, cerrado: 3 }[c.estado]; }
    else if (c.tipo === 'insumos') { pasos = [['Recibido', 'Pedido'], ['Preparando', 'Depósito Ricser'], ['En camino', 'En ruta'], ['Entregado', destino]]; actual = { nuevo: 0, preparacion: 1, despachado: 2, entregado: 3, cerrado: 3 }[c.estado]; }
    else if (c.tipo === 'visita') { medio = 'tecnico'; pasos = [['Recibido', 'Pedido'], ['Programada', 'Agenda'], ['Técnico en sitio', destino], ['Realizada', 'Informe']]; actual = { nuevo: 0, asignada: 1, en_sitio: 2, informada: 3, cerrado: 3 }[c.estado]; }
    else if (c.tipo === 'taller') { medio = 'taller'; pasos = [['Ingresado', U.fecha(c.taller.ingreso)], ['Diagnóstico', nombreTecnico(c.tecnicoId) || 'Sin técnico'], ['Reparación', c.taller.ubicacion], ['Listo', c.taller.prometido ? `Prometido ${U.fecha(c.taller.prometido)}` : 'Sin fecha'], ['Entregado', c.taller.retiro ? c.taller.retiro.quien : 'Retiro']]; actual = { ingresado: 0, diagnostico: 1, presupuesto: 1, repuesto: 2, reparacion: 2, prueba: 2, listo: 3, entregado: 4, cerrado: 4 }[c.estado]; }
    else { medio = 'remoto'; pasos = [['Recibido', 'Pedido'], ['Horario confirmado', 'Agenda'], ['Realizado', 'Conexión remota']]; actual = { nuevo: 0, agendado: 1, realizado: 2, cerrado: 2 }[c.estado]; }
    const cerradoAntes = c.estado === 'cerrado' && !completado(c);
    if (cerradoAntes) { pasos = [['Recibido', ''], ['Cerrado', '']]; actual = 1; }
    let pos = actual, donde, nota = '';
    const k = pasos.findIndex(x => x[0] === 'En camino');
    if (c.estado === 'despachado' && k > 0) {
      const a = avanceEnvio(c.envio, c.envio.origen === 'HanColor' ? 12 : 3);
      pos = k - 1 + 2 * a.f;
      donde = c.envio.origen === 'HanColor' ? tramoAereo(a.f, destino) : `En camino hacia ${destino}`;
      nota = a.demorado ? 'Pasó la fecha estimada de llegada.' : 'Posición estimada según la fecha de despacho y la de llegada.';
    } else donde = cerradoAntes ? 'Caso cerrado sin completar' : info.texto;
    const datos = c.envio ? [c.tipo === 'insumos' ? ['Pedido', c.envio.pedido] : ['Pieza', c.pieza], [c.envio.origen === 'HanColor' ? 'Guía aérea' : 'Guía', c.envio.guia || 'Todavía sin despachar'], ['Transportista', c.envio.transportista || 'A confirmar'],
      c.envio.recibido ? ['Recibido', U.fecha(c.envio.recibido)] : ['Llegada estimada', c.envio.eta ? U.fecha(c.envio.eta) : 'A confirmar']]
      : c.tipo === 'taller' ? [['Ingresó', U.fecha(c.taller.ingreso)], ['Prometido', c.taller.prometido ? U.fecha(c.taller.prometido) : 'Sin fecha'], ['Técnico', nombreTecnico(c.tecnicoId) || 'Sin asignar'], ['Ubicación', c.taller.ubicacion]]
      : [['Fecha y hora', c.turno ? U.fechaHora(c.turno) : 'A confirmar'], ['Técnico', nombreTecnico(c.tecnicoId) || 'A confirmar']];
    return { numero: c.numero, titulo: titulo(c), tipoNombre: TIPOS[c.tipo].nombre, equipo: e ? { modelo: e.modelo, serie: e.serie, foto: (Catalogo.de(e) || {}).id || '' } : null, medio, arco: medio === 'avion',
      pasos: pasos.map(([nombre, lugar]) => ({ nombre, lugar })), actual, pos, terminado: c.estado === 'cerrado' || PARA_CERRAR.includes(c.estado), malo: rechazada && !c.envio,
      donde, nota, datos, estadoTexto: info.texto, tono: info.tono };
  }

  /* Recibe una copia de vistaFabrica(): el destino es siempre Ricser, nunca el cliente */
  function recorridoFabrica(v) {
    if (v.resolucion !== 'aprobada') return null;
    const actual = v.estado === 'aprobado' ? 0 : v.estado === 'despachado' ? 1 : 2;
    let pos = actual, donde = actual === 0 ? 'Falta cargar la guía aérea' : 'Ricser confirmó la recepción', nota = '';
    if (actual === 1) { const a = avanceEnvio(v.envio, 12); pos = 2 * a.f; donde = tramoAereo(a.f, 'Ricser'); nota = 'Posición estimada según la fecha de despacho y la de llegada.'; }
    return { numero: v.numero, titulo: v.pieza, tipoNombre: 'Reclamo de garantía', equipo: { modelo: v.modelo, serie: v.serie, foto: v.foto }, medio: 'avion', arco: true,
      pasos: [{ nombre: 'Aprobada', lugar: 'Fábrica HanColor' }, { nombre: 'En camino', lugar: 'Vuelo y aduana' }, { nombre: 'Recibida', lugar: 'Ricser, Argentina' }],
      actual, pos, terminado: actual === 2, malo: false, donde, nota, estadoTexto: v.estadoTexto, tono: v.tono,
      datos: v.envio ? [['Guía aérea', v.envio.guia], ['Transportista', v.envio.transportista], ['Despachado', U.fecha(v.envio.despachado)], ['Llegada estimada', v.envio.eta ? U.fecha(v.envio.eta) : 'A confirmar']] : [] };
  }

  /* Seguimiento sin ingresar: solo con el número de caso o la guía exactos, y sin datos que identifiquen al cliente */
  function rastreoPublico(q) {
    const n = U.clave(q).replace(/^awb/, '');
    if (n.length < 6) return null;
    const c = db.casos.find(x => x.tipo !== 'insumos' && [x.numero, x.envio && x.envio.guia].filter(Boolean).some(k => U.clave(k).replace(/^awb/, '') === n));
    return c ? recorridoCliente(vistaCliente(c), { publico: true }) : null;
  }

  /* ---------- WhatsApp ---------- */
  const linkSeguimiento = numero => (entorno.sitio ? `${entorno.sitio}/seguimiento/${numero}` : '');
  /* Mensaje prearmado con el número de caso y el estado que ve el cliente (nunca el interno) */
  function textoWhatsApp(c, contactoId) {
    const v = vistaCliente(c), p = contacto(contactoId) || contacto(c.contactoId);
    const lineas = [`Hola ${p.nombre.split(' ')[0]}, te escribimos de Ricser por tu caso ${c.numero} (${c.tipo === 'taller' ? `${equipo(c.equipoId).modelo} en el taller` : `${v.tipoNombre.toLowerCase()}: ${v.titulo}`}).`, `Estado: ${v.estadoTexto}.`];
    if (v.turno && !v.finalizado && (v.tipo === 'visita' || v.tipo === 'remoto')) lineas.push(`${v.tipo === 'visita' ? 'Visita' : 'Conexión remota'}: ${U.dia(v.turno)} a las ${U.hora(v.turno)}${v.tecnico ? ' con ' + v.tecnico : ''}.`);
    if (c.tipo === 'taller' && !v.finalizado) {
      const t = c.taller, e = equipo(c.equipoId), lleva = t.accesorios.concat(t.otros || []).filter(Boolean);
      if (c.estado === 'ingresado') lineas.push(`Recibimos tu ${e.modelo} (serie ${e.serie}) el ${U.fecha(t.ingreso)}${lleva.length ? `, con: ${lleva.join(', ')}` : ''}.`);
      if (c.estado === 'presupuesto') {
        const p = t.presupuesto;
        lineas.push(`Presupuesto ${nombrePresupuesto(p)}:`, ...p.lineas.map(x => `- ${textoLinea(x)}: ${U.usd(subtotal(x))}`), `Total: ${U.usd(p.monto)}. ${p.condiciones}`.trim(), `Vale hasta el ${U.fecha(p.vence)}.`, '¿Lo aprobás? Respondé este mensaje y seguimos.');
      }
      if (t.prometido && !['presupuesto', 'listo'].includes(c.estado)) lineas.push(`Entrega estimada: ${U.fecha(t.prometido)}.`);
      if (c.estado === 'listo') lineas.push(`Ya podés pasar a retirarlo, ${U.HORARIO.texto}.${t.sinReparar ? ' Se retira sin reparar.' : t.trabajo ? ` Trabajo realizado: ${t.trabajo}` : ''}`);
    }
    if (c.fabrica && c.fabrica.reclamo) lineas.push(`Número de caso de garantía de HanColor: ${c.fabrica.reclamo}.`);
    if (v.envio && v.envio.guia && !v.envio.recibido) lineas.push(`Guía: ${v.envio.guia} (${v.envio.transportista})${v.envio.eta ? `, llega aprox. el ${U.fecha(v.envio.eta)}` : ''}.`);
    const link = c.tipo === 'insumos' ? '' : linkSeguimiento(c.numero);
    if (link) lineas.push(`Seguilo acá: ${link}`);
    return lineas.join('\n');
  }
  function registrarWhatsApp(casoId, d, actor) {
    const c = caso(casoId), t = String(d.texto || '').trim(), p = contacto(d.contactoId) || (c && contacto(c.contactoId));
    if (!c) return error('No encontramos el caso.');
    if (!t) return error('El mensaje está vacío.');
    if (!p || U.digitos(p.telefono).length < 8) return error('Ese contacto no tiene un teléfono cargado.');
    c.mensajes.push(Object.freeze({ id: nuevoId('m'), canal: 'cliente', via: 'whatsapp', autor: actor.nombre, rol: actor.rol, fecha: ahora(), texto: t }));
    comunicar({ canal: 'whatsapp', para: 'cliente', destinatario: `${p.nombre} · ${p.telefono}`, contactoId: p.id, cuerpo: t, casoId: c.id, quien: actor.nombre, leido: true });
    c.avisoCliente = null;
    log(actor, 'Avisó por WhatsApp', `A ${p.nombre} (${p.telefono}): ${t.replace(/\n/g, ' · ')}`, refC(c));
    emitir();
    return {};
  }

  /* ---------- HanColor: mail y grupo de WhatsApp ---------- */
  const RECORDABLES = ['fabrica', 'aprobado', 'despachado'];
  const PEDIDO_FABRICA = { fabrica: 'Necesitamos su respuesta sobre la garantía.', aprobado: 'Necesitamos la guía aérea del despacho.', despachado: '¿Tienen novedades del envío?' };
  function textoGrupoFabrica(c) {
    const v = vistaFabrica(c);
    return `Ricser · garantía ${v.numero}\nEquipo: ${v.modelo} · serie ${v.serie} · lote ${v.lote}\nPieza: ${v.pieza}\nEstado: ${v.estadoTexto}\n${PEDIDO_FABRICA[c.estado] || 'Seguimos este caso.'}`;
  }
  function avisoGrupo(casoId, actor, o = {}) {
    const c = caso(casoId);
    if (!c || !c.fabrica || !RECORDABLES.includes(c.estado)) return error('Este caso no está esperando a HanColor.');
    const texto = textoGrupoFabrica(c);
    if (revisarPrivacidad(texto, c.clienteId).length) return error('El aviso tiene datos del cliente: revisá el caso antes de enviarlo.');
    const ch = U.horaChina(), programado = !!o.programar && !ch.enHorario;
    const w = comunicar({ canal: 'whatsapp', para: 'grupo-fabrica', destinatario: 'Grupo Ricser · HanColor', cuerpo: texto, casoId: c.id, quien: actor.nombre, leido: true,
      estado: programado ? 'programado' : 'enviado', enviarDesde: programado ? U.iso(ch.abre) : '', enviado: programado ? '' : ahora() });
    log(actor, programado ? 'Programó un aviso al grupo de HanColor' : 'Avisó al grupo de HanColor', programado ? `Para ${U.fechaHora(ch.abre)}, cuando empieza la jornada en China` : texto.replace(/\n/g, ' · '), refC(c));
    emitir();
    return { aviso: w };
  }
  const avisosGrupo = () => db.comunicaciones.filter(w => w.para === 'grupo-fabrica');
  const listoParaEnviar = w => w.estado === 'programado' && (U.horaChina().enHorario || (!!w.enviarDesde && w.enviarDesde <= ahora()));
  function enviarProgramado(id, actor) {
    const w = db.comunicaciones.find(x => x.id === id);
    if (!w || w.estado !== 'programado') return error('Ese aviso ya se envió.');
    w.estado = 'enviado'; w.enviado = ahora();
    log(actor, 'Avisó al grupo de HanColor', w.cuerpo.replace(/\n/g, ' · '), refC(caso(w.casoId)));
    emitir();
    return { aviso: w };
  }
  function recordarPorMail(casoId, actor) {
    const c = caso(casoId);
    if (!c || !c.fabrica || !RECORDABLES.includes(c.estado)) return error('Este caso no está esperando a HanColor.');
    const pide = { fabrica: 'Seguimos esperando su respuesta sobre la garantía.', aprobado: 'Seguimos esperando la guía aérea del despacho.', despachado: 'La pieza todavía no llegó: ¿tienen novedades del envío?' }[c.estado];
    avisarFabrica(c, 'Recordatorio', pide, actor);
    c.ultimoRecordatorio = ahora();
    log(actor, 'Le recordó a HanColor por mail', pide, refC(c));
    emitir();
    return {};
  }

  /* ---------- Recordatorios: casos sin movimiento o esperando respuesta o envío ---------- */
  const ultimaActividad = c => { let u = c.actividad || c.creado; db.auditoria.forEach(a => { if (a.casoId === c.id && a.fecha > u) u = a.fecha; }); return u; };
  const TITULOS = { 'sin-derivar': 'Repuesto sin derivar', 'sin-respuesta': 'HanColor no respondió', 'sin-guia': 'Aprobada y sin despachar', rechazada: 'Rechazada: definir con el cliente', demorado: 'Pasó la fecha estimada de llegada', 'sin-movimiento': 'Sin movimiento', 'avisar-cliente': 'Novedad sin avisar al cliente', 'taller-vencido': 'Pasó la fecha prometida', 'taller-presupuesto': 'Presupuesto sin respuesta', 'taller-repuesto': 'El repuesto no llegó', 'taller-retiro': 'Listo y sin retirar' };
  function recordatorios() {
    const lista = [], hoy = ahora();
    db.casos.forEach(c => {
      if (!abierto(c) || (c.posponerHasta && c.posponerHasta > hoy)) return;
      const sumar = (tipo, desde, umbral, acciones) => { const h = (Date.now() - U.aFecha(desde)) / 36e5; if (h >= umbral) lista.push({ id: `${c.id}:${tipo}`, tipo, titulo: TITULOS[tipo], casoId: c.id, desde, horas: h, severidad: h >= umbral * 2 ? 'alta' : 'media', acciones }); };
      if (c.tipo === 'repuesto' && ['nuevo', 'revision'].includes(c.estado)) sumar('sin-derivar', c.creado, 24, ['abrir']);
      if (c.estado === 'fabrica') sumar('sin-respuesta', c.fabrica.derivado, 48, ['mail', 'grupo']);
      if (c.estado === 'aprobado') sumar('sin-guia', c.fabrica.respondido, 72, ['mail', 'grupo']);
      if (c.estado === 'rechazado') sumar('rechazada', c.fabrica.respondido, 24, ['whatsapp', 'abrir']);
      if (c.estado === 'despachado' && c.envio.eta && `${c.envio.eta}T18:00:00` < hoy) sumar('demorado', `${c.envio.eta}T18:00:00`, 0, c.envio.origen === 'HanColor' ? ['mail', 'grupo'] : ['abrir']);
      if (c.tipo === 'taller') {
        if (vencidoTaller(c)) sumar('taller-vencido', `${c.taller.prometido}T18:00:00`, 0, ['whatsapp', 'abrir']);
        if (c.estado === 'presupuesto') sumar('taller-presupuesto', c.taller.presupuesto.enviado, 72, ['whatsapp', 'abrir']);
        const tarde = c.taller.repuestos.filter(r => r.estado === 'pedido' && r.eta && r.eta < hoy.slice(0, 10)).sort((a, b) => a.eta.localeCompare(b.eta))[0];
        if (tarde) sumar('taller-repuesto', `${tarde.eta}T18:00:00`, 0, ['abrir']);
        if (c.estado === 'listo') sumar('taller-retiro', c.hitos.filter(h => h.estado === 'listo').pop().fecha, 72, ['whatsapp', 'abrir']);
      }
      const esperado = (c.tipo === 'taller' && (['presupuesto', 'repuesto', 'listo'].includes(c.estado) || c.taller.prometido >= hoy.slice(0, 10))) || (c.turno && c.turno > hoy) || (c.estado === 'despachado' && c.envio.eta >= hoy.slice(0, 10)) || c.estado === 'fabrica' || c.estado === 'aprobado';
      if (!esperado && !lista.some(r => r.casoId === c.id)) sumar('sin-movimiento', ultimaActividad(c), 120, ['abrir']);
      if (c.avisoCliente) sumar('avisar-cliente', c.avisoCliente.desde, 4, ['whatsapp']);
    });
    return lista.sort((a, b) => Number(b.severidad === 'alta') - Number(a.severidad === 'alta') || Number(esPrioridad(caso(b.casoId))) - Number(esPrioridad(caso(a.casoId))) || b.horas - a.horas);
  }
  function posponer(casoId, horas, actor) {
    const c = caso(casoId);
    if (!c) return error('No encontramos el caso.');
    c.posponerHasta = U.iso(new Date(instante() + horas * 36e5));
    log(actor, 'Pospuso un recordatorio', `Hasta ${U.fechaHora(c.posponerHasta)}`, refC(c));
    emitir();
    return {};
  }

  /* ---------- Acciones sobre casos ---------- */
  const guardarAdjuntos = (c, archivos, actor, opciones = {}) => (archivos || []).forEach(a => {
    c.adjuntos.push(Object.assign({ id: nuevoId('f'), nombre: a.nombre, tipo: a.tipo, mime: a.mime || '', tamano: a.tamano, ruta: a.ruta || '', quien: actor.nombre, rol: actor.rol, fecha: ahora(), cliente: actor.rol === 'Cliente', fabrica: false }, opciones));
    log(actor, 'Cargó un archivo', a.nombre, refC(c));
  });

  const siguienteCaso = () => `CASO-${ahora().slice(0, 4)}-${String(++db.contadores.caso).padStart(4, '0')}`;
  const siguientePedido = () => `PED-${ahora().slice(0, 4)}-${String(++db.contadores.pedido).padStart(4, '0')}`;

  function validarCaso(d) {
    const portal = (d.canal || 'portal') === 'portal';
    if (!TIPOS[d.tipo]) return 'Elegí el tipo de pedido.';
    if (!d.clienteId) return 'Elegí el cliente.';
    if (!d.contactoId) return 'Elegí quién lo pide.';
    if (portal && d.tipo === 'insumos') return 'Los insumos no se piden desde el portal.';
    if (portal && d.tipo === 'taller') return 'El ingreso al taller lo registra Coordinación cuando recibe el equipo.';
    if (d.tipo !== 'insumos' && !d.equipoId && !(d.tipo === 'visita' && portal)) return 'Elegí el equipo.';
    if (!cliente(d.clienteId)) return 'No encontramos ese cliente.';
    if ((contacto(d.contactoId) || {}).clienteId !== d.clienteId) return 'Esa persona no es de este cliente.';
    if (d.equipoId && (equipo(d.equipoId) || {}).clienteId !== d.clienteId) return 'Ese equipo no es de este cliente.';
    if (d.tipo === 'repuesto') {
      if (!String(d.pieza || '').trim()) return portal ? 'Elegí el repuesto que necesitás.' : 'Indicá qué pieza es.';
      if (portal && !PIEZAS_CLIENTE.includes(d.pieza)) return 'Elegí un repuesto de la lista.';
      if (portal && !(d.archivos || []).some(a => a.tipo === 'foto')) return 'Sacale una foto al repuesto: la necesitamos para mandarte la pieza correcta.';
      if (!portal && !String(d.descripcion || '').trim()) return 'Contanos qué está pasando.';
    }
    if (d.tipo === 'remoto') {
      if (!SUBTIPOS.includes(d.subtipo)) return 'Elegí qué tipo de soporte remoto necesitás.';
      if (portal && !((d.franjas || []).length || String(d.horarioNota || '').trim())) return 'Contanos en qué horario te queda cómodo que te contactemos.';
      if (portal && !String(d.descripcion || '').trim()) return 'Contanos brevemente por qué lo pedís.';
    }
    if (d.tipo === 'visita') {
      if (!ESTADO_EQUIPO[d.estadoEquipo]) return portal ? 'Elegí si es un servicio preventivo o una falla del equipo.' : 'Indicá en qué estado está el equipo: define la urgencia.';
      if (d.estadoEquipo !== 'preventivo' && !String(d.descripcion || '').trim()) return 'Contanos qué está pasando.';
    }
    if (d.tipo === 'taller') {
      const ya = tallerDe(d.equipoId);
      if (ya) return `Ese equipo ya está en el taller (${ya.numero}).`;
      if (!String(d.descripcion || '').trim()) return 'Contanos qué falla tiene o qué hay que hacerle.';
    }
    if (d.tipo === 'insumos') {
      const llenos = (d.items || []).filter(i => String(i.descripcion).trim() || Number(i.cantidad) > 1);
      if (!llenos.length) return 'Agregá al menos un insumo.';
      if (llenos.some(i => !String(i.descripcion).trim() || !(Number(i.cantidad) > 0))) return 'Cada renglón necesita descripción y una cantidad mayor a cero.';
    }
    return '';
  }

  function crearCaso(d, actor) {
    const falta = validarCaso(d);
    if (falta) return error(falta);
    const cl = cliente(d.clienteId);
    let equipoId = d.equipoId || '';
    if (!equipoId && d.tipo === 'visita') { const eqs = equiposDe(d.clienteId); if (eqs.length === 1) equipoId = eqs[0].id; }
    const e = equipoId ? equipo(equipoId) : null;
    const prioridad = d.tipo === 'visita' ? ESTADO_EQUIPO[d.estadoEquipo].prioridad : d.tipo === 'insumos' ? 'baja' : d.tipo === 'repuesto' && e && e.operacion === 'detenido' ? 'alta' : 'media';
    const r = d.razonId && razon(d.razonId);
    const razonId = r && r.clienteId === d.clienteId ? r.id : (e && e.razonId) || (razonPrincipal(d.clienteId) || {}).id || '';
    const numero = siguienteCaso();
    const c = { id: numero, numero, tipo: d.tipo, clienteId: d.clienteId, equipoId, contactoId: d.contactoId, creado: ahora(), creadoPor: actor.nombre, canal: d.canal || 'portal', estado: 'nuevo', prioridad,
      descripcion: String(d.descripcion || '').trim(), subtipo: d.tipo === 'remoto' ? d.subtipo : '', estadoEquipo: d.tipo === 'visita' ? d.estadoEquipo : '', pieza: d.tipo === 'repuesto' ? String(d.pieza).trim() : '',
      items: d.tipo === 'insumos' ? d.items.filter(i => String(i.descripcion).trim()).map(i => ({ descripcion: String(i.descripcion).trim(), cantidad: Number(i.cantidad), unidad: i.unidad || 'unidad' })) : [],
      tecnicoId: '', turno: '', cobertura: '', fabrica: null, envio: null, costos: { costo: 0, precio: 0 }, observaciones: [], mensajes: [], adjuntos: [], hitos: [], fueraDeHorario: !!d.fueraDeHorario, origenId: d.origenId || '', cerrado: '', resolucion: '',
      coordinadorId: cl.coordinadorId || (actor.rol === 'Coordinación' ? actor.id : ''), razonId, avisoCliente: null, posponerHasta: '', ultimoRecordatorio: '', primeraVez: null,
      contactoHorario: d.tipo === 'remoto' && ((d.franjas || []).length || String(d.horarioNota || '').trim()) ? { franjas: (d.franjas || []).filter(f => FRANJAS[f]), nota: String(d.horarioNota || '').trim() } : null };
    if (d.tipo === 'insumos') c.envio = { pedido: siguientePedido(), guia: '', transportista: '', origen: 'Ricser', despachado: '', eta: '', recibido: '' };
    if (d.tipo === 'taller') {
      c.estado = 'ingresado'; c.cobertura = d.cobertura === 'garantia' || (!d.cobertura && garantiaVigente(e)) ? 'garantia' : 'cargo';
      c.taller = { ingreso: c.creado, trajo: String(d.trajo || '').trim() || contacto(d.contactoId).nombre, recibio: actor.nombre, accesorios: ACCESORIOS.filter(x => (d.accesorios || []).includes(x)), otros: String(d.otros || '').trim(),
        estadoFisico: String(d.estadoFisico || '').trim(), ubicacion: String(d.ubicacion || '').trim() || UBICACIONES[0], prometido: '', prometidoInicial: '', diagnostico: '', trabajo: '', presupuesto: null, presupuestos: [], borrador: null, repuestos: [], reparaciones: [], sinCargo: false, sinReparar: false, retiro: null };
    }
    db.casos.push(c);
    log(actor, 'Creó el caso', `${TIPOS[c.tipo].nombre} · ${titulo(c)} · ${c.canal === 'telefono' ? 'carga por teléfono' : c.canal === 'tecnico' ? 'desde el campo' : c.canal === 'taller' ? 'desde el taller' : 'desde el portal'}${c.fueraDeHorario ? ' · fuera de horario' : ''}`, refC(c));
    guardarAdjuntos(c, d.archivos, actor);
    if (e && c.tipo === 'visita' && c.estadoEquipo !== 'preventivo' && e.operacion !== c.estadoEquipo) {
      log(actor, 'Actualizó el equipo', `Estado operativo: ${e.operacion} → ${c.estadoEquipo}`, refC(c));
      e.operacion = c.estadoEquipo;
    }
    if (c.taller) {
      if (e.operacion !== 'detenido') { log(actor, 'Actualizó el equipo', `Estado operativo: ${e.operacion} → detenido (está en el taller)`, refC(c)); e.operacion = 'detenido'; }
      log(actor, 'Recibió el equipo en el taller', [`Lo trajo ${c.taller.trajo}`, c.taller.accesorios.concat(c.taller.otros || []).filter(Boolean).join(', ') || 'sin accesorios', c.taller.estadoFisico].filter(Boolean).join(' · '), refC(c));
      pedirAvisoCliente(c);
    }
    if (!['telefono', 'taller'].includes(c.canal)) novedad(c, `Pedido nuevo${c.fueraDeHorario ? ' fuera de horario' : ''}: ${c.numero} (${cl.nombre})`);
    emitir();
    return { caso: c };
  }

  /* o.fueraDeHorario: el portal del cliente avisa si el mensaje llegó fuera del horario de atención */
  function mensaje(casoId, canal, texto, actor, o = {}) {
    const c = caso(casoId), t = String(texto || '').trim();
    if (!c) return error('No encontramos el caso.');
    if (!t) return error('Escribí un mensaje antes de enviarlo.');
    if (canal === 'fabrica') {
      if (!c.fabrica) return error('Este caso todavía no fue derivado a HanColor.');
      if (actor.rol !== 'Fábrica') { const h = revisarPrivacidad(t, c.clienteId); if (h.length) return error(frasePrivacidad(h)); }
    }
    const m = { id: nuevoId('m'), canal, autor: actor.nombre, rol: actor.rol, fecha: ahora(), texto: t };
    if (actor.rol === 'Cliente') Object.assign(m, { contactoId: actor.id, fueraDeHorario: !!o.fueraDeHorario });
    c.mensajes.push(Object.freeze(m));
    log(actor, canal === 'interno' ? 'Agregó una nota interna' : 'Envió un mensaje', `${CANALES[canal]}: ${t}`, refC(c));
    if (canal === 'cliente' && actor.rol === 'Cliente') novedad(c, `${cliente(c.clienteId).nombre} escribió en ${c.numero}`);
    if (canal === 'fabrica' && actor.rol === 'Fábrica') novedad(c, `HanColor escribió en ${c.numero}`);
    else if (canal === 'fabrica') avisarFabrica(c, 'Nuevo mensaje de Ricser', t);
    emitir();
    return {};
  }

  function adjuntar(casoId, archivos, actor) {
    const c = caso(casoId);
    if (!c) return error('No encontramos el caso.');
    if (!archivos || !archivos.length) return error('Elegí al menos un archivo.');
    guardarAdjuntos(c, archivos, actor);
    if (actor.rol === 'Cliente') novedad(c, `Archivos nuevos del cliente en ${c.numero}`);
    emitir();
    return {};
  }

  function compartir(casoId, adjuntoId, con, actor) {
    const c = caso(casoId), a = c && c.adjuntos.find(x => x.id === adjuntoId);
    if (!a) return error('No encontramos el archivo.');
    if (con === 'fabrica') {
      if (!c.fabrica) return error('Primero derivá el caso a HanColor.');
      if (a.tipo === 'pdf') return error('A la fábrica solo se le comparten fotos y videos: un PDF puede traer datos del cliente.');
    }
    a[con] = true;
    log(actor, con === 'fabrica' ? 'Compartió un archivo con HanColor' : 'Compartió un archivo con el cliente', a.nombre, refC(c));
    if (con === 'fabrica') avisarFabrica(c, 'Evidencia nueva', 'Ricser sumó evidencia al caso.');
    emitir();
    return {};
  }

  function derivar(casoId, d, actor) {
    const c = caso(casoId);
    const no = !c || c.tipo !== 'repuesto' ? 'Solo se derivan pedidos de repuesto.' : exigir(c, ['nuevo', 'revision']);
    if (no) return error(no);
    const pieza = String(d.pieza || '').trim(), descripcion = String(d.descripcion || '').trim();
    if (!pieza || !descripcion) return error('Completá la pieza y la descripción técnica.');
    const h = revisarPrivacidad(`${pieza}\n${descripcion}`, c.clienteId);
    if (h.length) return error(frasePrivacidad(h));
    c.pieza = pieza; c.cobertura = 'garantia';
    c.fabrica = { derivado: ahora(), descripcion, resolucion: 'pendiente', respuesta: '', respondido: '' };
    const compartidos = c.adjuntos.filter(a => (d.adjuntos || []).includes(a.id) && a.tipo !== 'pdf');
    compartidos.forEach(a => { a.fabrica = true; });
    pasarA(c, 'fabrica', actor);
    log(actor, 'Derivó a HanColor', `Pieza: ${pieza} · ${U.plural(compartidos.length, 'archivo compartido', 'archivos compartidos')} · Descripción: ${descripcion}`, refC(c));
    avisarFabrica(c, 'Nuevo caso de garantía', `Ricser derivó un reclamo por ${pieza}.`);
    emitir();
    return {};
  }

  function responderFabrica(casoId, resolucion, texto, actor) {
    const c = caso(casoId), no = exigir(c, ['fabrica']);
    if (no) return error(no);
    if (!['aprobada', 'rechazada'].includes(resolucion)) return error('Elegí si aprobás o rechazás la garantía.');
    const t = String(texto || '').trim();
    if (!t) return error('Escribí la respuesta técnica: Ricser la necesita para avanzar.');
    Object.assign(c.fabrica, { resolucion, respuesta: t, respondido: ahora() });
    pasarA(c, resolucion === 'aprobada' ? 'aprobado' : 'rechazado', actor);
    log(actor, resolucion === 'aprobada' ? 'Aprobó la garantía' : 'Rechazó la garantía', t, refC(c));
    novedad(c, `HanColor ${resolucion === 'aprobada' ? 'aprobó' : 'rechazó'} la garantía de ${c.numero}`);
    emitir();
    return {};
  }

  function despachar(casoId, d, actor) {
    const c = caso(casoId);
    if (!c) return error('No encontramos el caso.');
    const deFabrica = actor.rol === 'Fábrica';
    const no = exigir(c, deFabrica ? ['aprobado'] : c.tipo === 'insumos' ? ['preparacion'] : c.tipo === 'repuesto' ? ['nuevo', 'revision', 'rechazado'] : []);
    if (no) return error(no);
    const guia = String(d.guia || '').trim(), transportista = String(d.transportista || '').trim();
    if (!guia) return error(deFabrica ? 'Cargá el número de guía aérea.' : 'Cargá el número de guía o remito.');
    if (!transportista) return error('Indicá el transportista.');
    if (db.casos.some(x => x !== c && x.envio && x.envio.guia && U.clave(x.envio.guia) === U.clave(guia))) return error('Esa guía ya está cargada en otro caso.');
    if (c.tipo === 'repuesto' && !deFabrica) c.cobertura = 'cargo';
    c.envio = { pedido: (c.envio && c.envio.pedido) || siguientePedido(), guia, transportista, origen: deFabrica ? 'HanColor' : 'Ricser', despachado: ahora(), eta: d.eta || '', recibido: '' };
    pasarA(c, 'despachado', actor, `Guía ${guia} (${transportista})`);
    if (deFabrica) novedad(c, `HanColor despachó la pieza de ${c.numero}: guía ${guia}`);
    emitir();
    return {};
  }

  function registrarLlegada(casoId, actor) {
    const c = caso(casoId), no = exigir(c, ['despachado']);
    if (no) return error(no);
    c.envio.recibido = ahora();
    pasarA(c, c.tipo === 'insumos' ? 'entregado' : 'recibido', actor);
    if (c.fabrica && c.envio.origen === 'HanColor') avisarFabrica(c, 'La pieza llegó', 'Ricser confirmó la recepción de la pieza.');
    db.casos.filter(x => x.taller).forEach(x => x.taller.repuestos.filter(r => r.casoId === c.id).forEach(r => llegoPara(x, r, actor)));
    emitir();
    return {};
  }

  /* Se mira el día y no la hora: a veces se anota con el técnico ya en camino. Cambiar solo el técnico de una visita atrasada se puede */
  const turnoPasado = (turno, actual) => {
    const t = String(turno || '').slice(0, 16);
    return t && t.slice(0, 10) < ahora().slice(0, 10) && t !== String(actual || '').slice(0, 16) ? 'La fecha no puede ser anterior a hoy.' : '';
  };

  /* Si el cliente no eligió el equipo (visita desde el portal), Coordinación lo define al asignar */
  function asignarVisita(casoId, tecnicoId, turno, actor, equipoId) {
    const c = caso(casoId), no = exigir(c, ['nuevo', 'asignada']);
    if (no) return error(no);
    if (!c.equipoId) {
      const e = equipoId && equipo(equipoId);
      if (!e || e.clienteId !== c.clienteId) return error('Elegí el equipo de la visita: el cliente no lo indicó.');
      c.equipoId = e.id;
      if (!c.razonId) c.razonId = e.razonId;
      log(actor, 'Definió el equipo de la visita', `${e.modelo} · serie ${e.serie} · ${e.direccion}, ${e.localidad}`, refC(c));
    }
    if (!tecnicoId) return error('Elegí el técnico.');
    if (!turno) return error('Cargá la fecha y la hora de la visita.');
    const pasado = turnoPasado(turno, c.turno);
    if (pasado) return error(pasado);
    const reasignada = c.estado === 'asignada';
    c.tecnicoId = tecnicoId; c.turno = turno.length === 16 ? turno + ':00' : turno;
    const detalle = `${nombreTecnico(tecnicoId)} · ${U.fechaHora(c.turno)}`;
    if (reasignada) { log(actor, 'Reprogramó la visita', detalle, refC(c)); pedirAvisoCliente(c); } else pasarA(c, 'asignada', actor, detalle);
    emitir();
    return {};
  }

  function agendarRemoto(casoId, turno, tecnicoId, actor) {
    const c = caso(casoId), no = exigir(c, ['nuevo', 'agendado']);
    if (no) return error(no);
    if (!turno) return error('Cargá la fecha y la hora de la conexión.');
    const pasado = turnoPasado(turno, c.turno);
    if (pasado) return error(pasado);
    const reprogramado = c.estado === 'agendado';
    c.turno = turno.length === 16 ? turno + ':00' : turno; c.tecnicoId = tecnicoId || '';
    const detalle = `${U.fechaHora(c.turno)}${tecnicoId ? ' · ' + nombreTecnico(tecnicoId) : ''}`;
    if (reprogramado) { log(actor, 'Reprogramó el soporte remoto', detalle, refC(c)); pedirAvisoCliente(c); } else pasarA(c, 'agendado', actor, detalle);
    emitir();
    return {};
  }

  /* Pasos simples sin datos extra */
  const PASOS_SIMPLES = { revision: { de: ['nuevo'], tipo: 'repuesto' }, preparacion: { de: ['nuevo'], tipo: 'insumos' }, realizado: { de: ['agendado'], tipo: 'remoto' } };
  function avanzar(casoId, estado, actor) {
    const c = caso(casoId), paso = PASOS_SIMPLES[estado];
    const no = !paso || !c || c.tipo !== paso.tipo ? 'Esta acción no corresponde a este caso.' : exigir(c, paso.de);
    if (no) return error(no);
    pasarA(c, estado, actor);
    emitir();
    return {};
  }

  function cambiarPrioridad(casoId, prioridad, actor) {
    const c = caso(casoId);
    if (!c || !PRIORIDADES[prioridad] || c.prioridad === prioridad) return {};
    log(actor, 'Cambió la prioridad', `${PRIORIDADES[c.prioridad]} → ${PRIORIDADES[prioridad]}`, refC(c));
    c.prioridad = prioridad;
    emitir();
    return {};
  }

  function llegarASitio(casoId, actor) {
    const c = caso(casoId), no = exigir(c, ['asignada']);
    if (no) return error(no);
    pasarA(c, 'en_sitio', actor);
    emitir();
    return {};
  }

  function cargarInforme(casoId, d, actor) {
    const c = caso(casoId), no = exigir(c, ['asignada', 'en_sitio']);
    if (no) return error(no);
    const texto = String(d.observaciones || '').trim();
    const archivos = d.archivos || [];
    if (d.finalizar) {
      if (!texto && !c.observaciones.length) return error('Para finalizar, escribí qué hiciste y cómo quedó el equipo.');
      if (!d.operacion) return error('Indicá en qué estado queda el equipo.');
    } else if (!texto && !archivos.length) return error('Escribí una observación o adjuntá un archivo.');
    if (c.estado === 'asignada') pasarA(c, 'en_sitio', actor);
    if (texto) {
      c.observaciones.push(Object.freeze({ fecha: ahora(), quien: actor.nombre, texto }));
      log(actor, 'Cargó una observación de campo', texto, refC(c));
    }
    guardarAdjuntos(c, archivos, actor);
    if (d.finalizar) {
      const e = equipo(c.equipoId);
      if (e && e.operacion !== d.operacion) { log(actor, 'Actualizó el equipo', `Estado operativo: ${e.operacion} → ${d.operacion}`, refC(c)); e.operacion = d.operacion; }
      pasarA(c, 'informada', actor, `El equipo queda ${d.operacion}`);
      novedad(c, `${actor.nombre} cerró la visita ${c.numero}: falta la devolución al cliente`);
    }
    emitir();
    return {};
  }

  /* El técnico pide la pieza en campo: nace un caso de repuesto enlazado con la visita y el equipo. */
  function pedirPieza(visitaId, d, actor) {
    const v = caso(visitaId);
    if (!v) return error('No encontramos la visita.');
    if (!String(d.pieza || '').trim()) return error('Indicá qué pieza hace falta.');
    if (!String(d.descripcion || '').trim()) return error('Describí la falla: es lo que va a leer Coordinación para reclamar la garantía.');
    const r = crearCaso({ tipo: 'repuesto', clienteId: v.clienteId, equipoId: v.equipoId, contactoId: v.contactoId, pieza: d.pieza, descripcion: d.descripcion, archivos: d.archivos, canal: 'tecnico', origenId: v.id }, actor);
    if (r.error) return r;
    log(actor, 'Pidió una pieza por garantía', `${d.pieza} → ${r.caso.numero}`, refC(v));
    emitir();
    return r;
  }

  /* o.primeraVez: en visitas y remotos, si se resolvió en la primera intervención (alimenta los informes) */
  function cerrar(casoId, resolucion, actor, o = {}) {
    const c = caso(casoId), t = String(resolucion || '').trim();
    if (!c || !abierto(c)) return error('El caso ya está cerrado.');
    if (!t) return error('Escribí cómo se resolvió antes de cerrar.');
    if (c.tipo === 'taller' && c.estado !== 'ingresado') return error('El equipo está en el taller: registrá la entrega para cerrar el caso.');
    c.resolucion = t; c.cerrado = ahora(); c.avisoCliente = null;
    if ((c.tipo === 'visita' || c.tipo === 'remoto') && typeof o.primeraVez === 'boolean') c.primeraVez = o.primeraVez;
    pasarA(c, 'cerrado', actor, t);
    emitir();
    return {};
  }

  function guardarCostos(casoId, costo, precio, actor) {
    const c = caso(casoId);
    const nuevo = { costo: Math.max(0, Number(costo) || 0), precio: Math.max(0, Number(precio) || 0) };
    if (nuevo.costo === c.costos.costo && nuevo.precio === c.costos.precio) return {};
    const cambios = [['costo', 'Costo'], ['precio', 'Precio']].filter(([k]) => nuevo[k] !== c.costos[k]).map(([k, n]) => `${n} ${U.usd(c.costos[k])} → ${U.usd(nuevo[k])}`);
    log(actor, 'Actualizó los costos', cambios.join(' · '), refC(c));
    c.costos = nuevo;
    emitir();
    return {};
  }

  function registrarCobro(casoId, d, actor) {
    const c = caso(casoId), monto = Number(d.monto);
    if (!c.equipoId) return error('El caso no tiene un equipo asociado.');
    if (!String(d.concepto || '').trim() || !(monto > 0)) return error('Completá el concepto y un importe mayor a cero.');
    db.cobros.push(Object.freeze({ id: nuevoId('k'), equipoId: c.equipoId, casoId: c.id, fecha: ahora(), concepto: d.concepto.trim(), monto, estado: d.estado || 'Pendiente', razonId: d.razonId || c.razonId, comprobante: String(d.comprobante || '').trim() }));
    log(actor, 'Registró un cobro', `${d.concepto.trim()} · ${U.usd(monto)} · ${d.estado} · ${(razon(d.razonId || c.razonId) || {}).nombre || ''}`, refC(c));
    emitir();
    return {};
  }

  /* ---------- Facturación ---------- */
  function hacerPrincipal(razonId, actor) {
    const r = razon(razonId);
    if (!r) return error('No encontramos la razón social.');
    if (r.principal) return {};
    razonesDe(r.clienteId).forEach(x => { x.principal = x.id === razonId; });
    log(actor, 'Cambió la razón social principal', r.nombre, { clienteId: r.clienteId });
    emitir();
    return {};
  }
  function facturarCaso(casoId, razonId, actor) {
    const c = caso(casoId), r = razon(razonId);
    if (!c || !r || r.clienteId !== c.clienteId) return error('Esa razón social no es de este cliente.');
    if (c.razonId === razonId) return {};
    log(actor, 'Cambió a quién se factura', `${(razon(c.razonId) || {}).nombre || '—'} → ${r.nombre}`, refC(c));
    c.razonId = razonId;
    emitir();
    return {};
  }
  function facturarEquipo(equipoId, razonId, actor) {
    const e = equipo(equipoId), r = razon(razonId);
    if (!e || !r || r.clienteId !== e.clienteId) return error('Esa razón social no es de este cliente.');
    if (e.razonId === razonId) return {};
    log(actor, 'Cambió a quién se factura el equipo', `${e.modelo} (${e.serie}): ${(razon(e.razonId) || {}).nombre || '—'} → ${r.nombre}`, { equipoId, clienteId: e.clienteId });
    e.razonId = razonId;
    emitir();
    return {};
  }
  const cuitOcupado = cuit => db.razones.find(x => U.digitos(x.cuit) === U.digitos(cuit));
  const agregarRazon = (clienteId, d, actor) => {
    if (!String(d.nombre || '').trim() || U.digitos(d.cuit).length !== 11) return error('Completá la razón social y un CUIT de 11 números.');
    const otro = cuitOcupado(d.cuit);
    if (otro) return error(otro.clienteId === clienteId ? 'Ese CUIT ya está cargado en este cliente.' : `Ese CUIT ya es de ${cliente(otro.clienteId).nombre}. Para no duplicar el cliente, sumá la razón social en su ficha.`);
    const primera = !razonesDe(clienteId).length;
    const r = { id: nuevoId('r'), clienteId, nombre: d.nombre.trim(), cuit: d.cuit.trim(), iva: d.iva || 'Responsable inscripto', domicilio: String(d.domicilio || '').trim(), principal: primera };
    db.razones.push(r);
    log(actor, 'Agregó una razón social', `${r.nombre} · ${r.cuit}`, { clienteId });
    if (d.principal && !primera) hacerPrincipal(r.id, actor);
    emitir();
    return { razon: r };
  };

  /* ---------- Clientes y equipos ---------- */
  function clasificar(clienteId, valor, actor) {
    const cl = cliente(clienteId);
    if (!cl || !CLASIFICACION[valor] || cl.clasificacion === valor) return {};
    log(actor, 'Cambió la clasificación del cliente', `${CLASIFICACION[cl.clasificacion]} → ${CLASIFICACION[valor]}`, { clienteId });
    cl.clasificacion = valor;
    emitir();
    return {};
  }
  function asignarCoordinador(clienteId, coordId, actor) {
    const cl = cliente(clienteId), u = usuario(coordId);
    if (!cl || !u || u.rol !== 'Coordinación' || cl.coordinadorId === coordId) return {};
    log(actor, 'Cambió el coordinador del cliente', `${nombreTecnico(cl.coordinadorId)} → ${u.nombre}`, { clienteId });
    cl.coordinadorId = coordId;
    casosDe(clienteId).filter(abierto).forEach(c => { c.coordinadorId = coordId; });
    emitir();
    return {};
  }

  const CAMPOS_EQUIPO = { uso: 'Uso acumulado (h)', cabezal: 'Colocación del cabezal', garantiaHasta: 'Garantía hasta', direccion: 'Dirección', localidad: 'Localidad', operacion: 'Estado operativo' };
  function actualizarEquipo(equipoId, cambios, actor) {
    const e = equipo(equipoId);
    if (!String(cambios.direccion || '').trim() || !String(cambios.localidad || '').trim()) return error('El equipo necesita dirección y localidad.');
    const hechos = [];
    Object.entries(CAMPOS_EQUIPO).forEach(([k, nombre]) => {
      if (cambios[k] === undefined) return;
      const v = k === 'uso' ? Math.max(0, Number(cambios[k]) || 0) : String(cambios[k]).trim();
      if (v !== e[k]) { hechos.push(`${nombre}: ${e[k] === '' ? '—' : e[k]} → ${v === '' ? '—' : v}`); e[k] = v; }
    });
    if (cambios.pre) {
      Object.keys(cambios.pre).forEach(k => { if (cambios.pre[k] !== e.pre[k]) { hechos.push(`Instalación (${k}): ${e.pre[k] || '—'} → ${cambios.pre[k] || '—'}`); e.pre[k] = cambios.pre[k]; } });
    }
    if (hechos.length) { log(actor, 'Actualizó el equipo', hechos.join(' · '), { equipoId, clienteId: e.clienteId }); emitir(); }
    return {};
  }

  function agregarCodigo(equipoId, tipo, codigo, actor) {
    const e = equipo(equipoId);
    if (!String(tipo).trim() || !String(codigo).trim()) return error('Completá el tipo y el código.');
    e.codigos.push(Object.freeze({ tipo: tipo.trim(), codigo: codigo.trim(), fecha: ahora() }));
    log(actor, 'Cargó un código de activación', `${tipo.trim()} · ${e.serie}`, { equipoId, clienteId: e.clienteId });
    emitir();
    return {};
  }

  function agregarContacto(clienteId, d, actor) {
    if (!String(d.nombre || '').trim() || U.digitos(d.telefono).length < 8) return error('Completá el nombre y un teléfono de al menos 8 números.');
    const p = { id: nuevoId('p'), clienteId, nombre: d.nombre.trim(), puesto: String(d.puesto || '').trim() || 'Contacto', telefono: d.telefono.trim(), mail: String(d.mail || '').trim() }; // el acceso al portal lo da el Administrador General
    db.contactos.push(p);
    log(actor, 'Agregó un contacto', `${p.nombre} · ${p.puesto}`, { clienteId });
    emitir();
    return { contacto: p };
  }

  function crearCliente(d, actor) {
    if (!String(d.nombre || '').trim()) return error('Poné el nombre de la empresa.');
    if (!String(d.contacto || '').trim() || U.digitos(d.telefono).length < 8) return error('Completá quién llama y un teléfono de al menos 8 números.');
    if (db.clientes.some(c => U.clave(c.nombre) === U.clave(d.nombre))) return error('Ya existe un cliente con ese nombre.');
    if (String(d.cuit || '').trim()) {
      if (U.digitos(d.cuit).length !== 11) return error('El CUIT tiene que tener 11 números.');
      const otro = cuitOcupado(d.cuit);
      if (otro) return error(`Ese CUIT ya es de ${cliente(otro.clienteId).nombre}: abrí ese cliente en lugar de crear otro.`);
    }
    const coordinadorId = actor.rol === 'Coordinación' ? actor.id : d.coordinadorId;
    if (!coordinadores().some(u => u.id === coordinadorId)) return error('Elegí qué coordinador atiende a la empresa.');
    const cl = { id: nuevoId('c'), nombre: d.nombre.trim(), localidad: String(d.localidad || '').trim(), desde: ahora().slice(0, 10), nota: '', clasificacion: d.clasificacion === 'prioridad' ? 'prioridad' : 'normal', coordinadorId };
    db.clientes.push(cl);
    log(actor, 'Creó el cliente', cl.nombre, { clienteId: cl.id });
    if (String(d.cuit || '').trim()) agregarRazon(cl.id, { nombre: String(d.razon || '').trim() || cl.nombre, cuit: d.cuit }, actor);
    const r = agregarContacto(cl.id, { nombre: d.contacto, telefono: d.telefono, mail: d.mail, puesto: 'Contacto' }, actor);
    return { cliente: cl, contacto: r.contacto };
  }

  function agregarEquipo(clienteId, d, actor) {
    const falta = ['modelo', 'serie', 'direccion', 'localidad'].filter(k => !String(d[k] || '').trim());
    if (falta.length) return error('Completá modelo, número de serie, dirección y localidad.');
    if (db.equipos.some(e => U.clave(e.serie) === U.clave(d.serie))) return error('Ya hay un equipo con ese número de serie.');
    const contactoSitio = d.contactoId || (contactosDe(clienteId)[0] || {}).id || '';
    const e = { id: nuevoId('e'), clienteId, razonId: d.razonId || (razonPrincipal(clienteId) || {}).id || '', modelo: d.modelo.trim(), foto: '', serie: d.serie.trim(), lote: String(d.lote || '').trim(), direccion: d.direccion.trim(), localidad: d.localidad.trim(), contactoId: contactoSitio,
      instalado: d.instalado || '', garantiaHasta: d.garantiaHasta || '', uso: 0, cabezal: '', operacion: 'operativo', codigos: [], pre: { estadoLugar: 'Sin relevar', electrico: 'Sin relevar', espacio: 'Sin relevar', observaciones: '' } };
    db.equipos.push(e);
    log(actor, 'Agregó un equipo', `${e.modelo} · serie ${e.serie}`, { clienteId, equipoId: e.id });
    emitir();
    return { equipo: e };
  }

  /* Migración inicial desde Nexa: recibe solo filas ya validadas. Si el cliente existe, le suma la razón social y el equipo */
  function importar(filas, actor) {
    let clientes = 0, equipos = 0;
    filas.forEach(f => {
      let cl = db.clientes.find(c => U.clave(c.nombre) === U.clave(f.cliente));
      if (!cl) {
        cl = { id: nuevoId('c'), nombre: f.cliente, localidad: f.localidad, desde: ahora().slice(0, 10), nota: 'Importado desde Nexa.', clasificacion: 'normal', coordinadorId: actor.rol === 'Coordinación' ? actor.id : (coordinadores()[0] || {}).id };
        db.clientes.push(cl); clientes++;
        log(actor, 'Importó un cliente desde Nexa', cl.nombre, { clienteId: cl.id });
      }
      let r = db.razones.find(x => x.clienteId === cl.id && U.digitos(x.cuit) === U.digitos(f.cuit));
      if (!r) { r = { id: nuevoId('r'), clienteId: cl.id, nombre: f.razon_social, cuit: f.cuit, iva: 'A confirmar', domicilio: '', principal: !razonesDe(cl.id).length }; db.razones.push(r); }
      let p = db.contactos.find(x => x.clienteId === cl.id && U.digitos(x.telefono) === U.digitos(f.telefono));
      if (!p && f.contacto) { p = { id: nuevoId('p'), clienteId: cl.id, nombre: f.contacto, puesto: 'Contacto', telefono: f.telefono, mail: f.mail }; db.contactos.push(p); }
      const e = { id: nuevoId('e'), clienteId: cl.id, razonId: r.id, modelo: f.equipo_modelo, foto: '', serie: f.serie, lote: f.lote, direccion: f.direccion, localidad: f.localidad, contactoId: p ? p.id : '',
        instalado: f.instalado, garantiaHasta: f.garantia, uso: 0, cabezal: '', operacion: 'operativo', codigos: [], pre: { estadoLugar: 'Sin relevar', electrico: 'Sin relevar', espacio: 'Sin relevar', observaciones: '' } };
      db.equipos.push(e); equipos++;
      log(actor, 'Importó un equipo desde Nexa', `${e.modelo} · serie ${e.serie}`, { clienteId: cl.id, equipoId: e.id });
    });
    log(actor, 'Terminó una importación', `${clientes} clientes nuevos y ${equipos} equipos`);
    emitir();
    return { clientes, equipos };
  }

  /* ---------- Taller: control de los equipos que entran para servicio ----------
     Un ingreso es un caso más (número, historial, WhatsApp, seguimiento e informes) con sus propias etapas. Un equipo sale
     del taller solo cuando se registra la entrega. TODO: confirmar etapas, accesorios y ubicaciones con Ricser */
  const ACCESORIOS = ['Cable de alimentación', 'Cable de red o USB', 'Dongle o licencia del RIP', 'Cabezales sueltos', 'Tintas cargadas', 'Rodillos o bandejas', 'Caja o embalaje'];
  const UBICACIONES = ['Recepción', 'Banco 1', 'Banco 2', 'Zona de equipos grandes', 'Mesa de prueba', 'Estante de retiro'];
  const RESULTADOS = { operativo: 'Reparado y probado', 'con-fallas': 'Funciona con fallas', 'sin-reparar': 'Sale sin reparar' };
  const enTaller = () => db.casos.filter(c => c.tipo === 'taller' && abierto(c));
  const tallerDe = equipoId => (equipoId && enTaller().find(c => c.equipoId === equipoId)) || null;
  const vencidoTaller = c => c.tipo === 'taller' && abierto(c) && c.estado !== 'listo' && !!c.taller.prometido && c.taller.prometido < ahora().slice(0, 10);
  /* Días de calendario: lo que entró ayer a última hora ya lleva un día */
  const diasEnTaller = c => Math.max(0, Math.round(U.diasEntre(c.taller.ingreso.slice(0, 10), (c.taller.retiro ? c.taller.retiro.fecha : ahora()).slice(0, 10))));
  const exigirTaller = (c, estados) => (!c || c.tipo !== 'taller' ? 'Ese caso no es un ingreso al taller.' : exigir(c, estados));
  const fechaPasada = f => (f && f < ahora().slice(0, 10) ? 'La fecha prometida no puede ser anterior a hoy.' : '');
  const textoDiag = (c, d) => String(d.diagnostico || '').trim() || c.taller.diagnostico;
  const anotarDiag = (c, t, actor) => { if (t && t !== c.taller.diagnostico) { c.taller.diagnostico = t; log(actor, 'Cargó el diagnóstico', t, refC(c)); } };

  function iniciarTaller(casoId, d, actor) {
    const c = caso(casoId), no = exigirTaller(c, ['ingresado']) || (!d.tecnico && 'Elegí el técnico que lo va a revisar.') || fechaPasada(d.prometido);
    if (no) return error(no);
    c.tecnicoId = d.tecnico;
    if (String(d.ubicacion || '').trim()) c.taller.ubicacion = d.ubicacion.trim();
    if (d.prometido) { c.taller.prometido = d.prometido; c.taller.prometidoInicial = d.prometido; }
    pasarA(c, 'diagnostico', actor, [nombreTecnico(d.tecnico), c.taller.ubicacion, d.prometido && `entrega estimada ${U.fecha(d.prometido)}`].filter(Boolean).join(' · '));
    emitir();
    return {};
  }
  /* ---------- Stock de repuestos del taller. TODO: confirmar con Ricser piezas, mínimos, ubicaciones y precios ----------
     "Disponible" es lo que hay menos lo reservado para reparaciones. Todo movimiento queda en el historial. */
  const ESTADO_REP = { falta: ['Falta', 'peligro'], reservado: ['Reservado', 'ok'], pedido: ['Pedido', 'aviso'], llego: ['Llegó', 'ok'], usado: ['Usado', 'info'], liberado: ['No hizo falta', 'neutro'] };
  const stockDe = id => db.stock.find(x => x.id === id) || null;
  const reservas = id => db.casos.filter(c => c.taller).flatMap(c => c.taller.repuestos.filter(r => r.estado === 'reservado' && r.stockId === id).map(r => ({ caso: c, cantidad: r.cantidad })));
  const disponible = x => x.cantidad - reservas(x.id).reduce((n, r) => n + r.cantidad, 0);
  const sirvePara = (x, modelo) => !x.modelos.length || x.modelos.some(m => U.clave(m) === U.clave(modelo));
  const buscarStock = (pieza, modelo) => db.stock.filter(x => U.clave(x.pieza) === U.clave(pieza) && sirvePara(x, modelo)).sort((a, b) => disponible(b) - disponible(a))[0] || null;
  const stockBajo = () => db.stock.filter(x => disponible(x) < x.minimo);
  const entero = (v, min, max) => { const n = Number(String(v == null ? '' : v).replace(',', '.')); return String(v).trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null; };
  const listaModelos = t => String(t || '').split(',').map(x => x.trim()).filter(Boolean);
  const sumarStock = (pieza, cantidad, modelo, motivo, actor, ref = {}, stockId = '') => {
    let x = stockDe(stockId) || buscarStock(pieza, modelo);
    if (!x) { x = { id: nuevoId('s'), pieza, modelos: modelo ? [modelo] : [], cantidad: 0, minimo: 0, ubicacion: 'Sin ubicar', precio: 0 }; db.stock.push(x); }
    x.cantidad += cantidad;
    log(actor, 'Entró un repuesto al stock', `${pieza} × ${cantidad} · ${motivo} · quedan ${x.cantidad}`, ref);
  };
  function agregarStock(d, actor) {
    const pieza = String(d.pieza || '').trim(), modelos = listaModelos(d.modelos), cantidad = entero(d.cantidad, 0, 9999), minimo = entero(d.minimo || 0, 0, 9999), precio = Number(d.precio) || 0;
    if (!pieza) return error('Escribí qué repuesto es.');
    if (cantidad === null || minimo === null) return error('La cantidad y el mínimo son números enteros, desde 0.');
    const clave = l => l.map(U.clave).sort().join('|');
    if (db.stock.some(x => U.clave(x.pieza) === U.clave(pieza) && clave(x.modelos) === clave(modelos))) return error('Ese repuesto ya está en el stock: ajustá la cantidad.');
    const x = { id: nuevoId('s'), pieza: PIEZAS.find(p => U.clave(p) === U.clave(pieza)) || pieza, modelos, cantidad, minimo, ubicacion: String(d.ubicacion || '').trim() || 'Sin ubicar', precio: Math.max(0, precio) };
    db.stock.push(x);
    log(actor, 'Sumó un repuesto al stock', `${x.pieza} × ${cantidad} · ${modelos.join(', ') || 'todos los modelos'} · ${x.ubicacion}`);
    emitir();
    return { stock: x };
  }
  function ajustarStock(id, d, actor) {
    const x = stockDe(id), cantidad = entero(d.cantidad, 0, 9999), minimo = entero(d.minimo, 0, 9999), ubicacion = String(d.ubicacion || '').trim() || 'Sin ubicar', precio = Math.max(0, Number(d.precio) || 0), motivo = String(d.motivo || '').trim();
    if (!x) return error('No encontramos ese repuesto.');
    if (cantidad === null || minimo === null) return error('La cantidad y el mínimo son números enteros, desde 0.');
    const tomadas = x.cantidad - disponible(x);
    if (cantidad < tomadas) return error(`Hay ${tomadas} ${tomadas === 1 ? 'unidad reservada' : 'unidades reservadas'} para el taller: soltalas antes de bajar el stock.`);
    if (cantidad !== x.cantidad && !motivo) return error('Anotá por qué cambia la cantidad: conteo, compra, rotura…');
    const hechos = [[x.cantidad, cantidad, 'cantidad'], [x.minimo, minimo, 'mínimo'], [x.ubicacion, ubicacion, 'ubicación'], [x.precio, precio, 'precio']].filter(([a, b]) => a !== b).map(([a, b, n]) => `${n} ${a} → ${b}`);
    if (!hechos.length) return {};
    Object.assign(x, { cantidad, minimo, ubicacion, precio });
    log(actor, 'Ajustó el stock', `${x.pieza}: ${hechos.join(' · ')}${motivo ? ' · ' + motivo : ''}`);
    emitir();
    return {};
  }
  function reponerStock(id, d, actor) {
    const x = stockDe(id), cantidad = entero(d.cantidad, 1, 9999), proveedor = String(d.proveedor || '').trim();
    if (!x) return error('No encontramos ese repuesto.');
    if (cantidad === null) return error('Poné cuántas unidades pedís.');
    if (!proveedor) return error('Anotá a quién se lo pedís.');
    if (d.eta && d.eta < ahora().slice(0, 10)) return error('La llegada estimada no puede ser anterior a hoy.');
    db.reposiciones.push({ id: nuevoId('re'), stockId: x.id, cantidad, proveedor, eta: d.eta || '', pedido: ahora(), quien: actor.nombre, estado: 'pedido', recibido: '' });
    log(actor, 'Pidió reposición de stock', `${x.pieza} × ${cantidad} · ${proveedor}${d.eta ? ` · llega ${U.fecha(d.eta)}` : ''}`);
    emitir();
    return {};
  }
  function llegoReposicion(id, actor) {
    const p = db.reposiciones.find(y => y.id === id), x = p && stockDe(p.stockId);
    if (!p || !['pedido', 'despachado'].includes(p.estado)) return error('Esa reposición ya está registrada.');
    Object.assign(p, { estado: 'recibido', recibido: ahora() });
    /* Si se pidió para una reparación, va directo a esa reparación y no al stock */
    const c = p.casoId ? caso(p.casoId) : null, r = c && lineaRep(c, p.lineaId);
    if (r && r.estado === 'pedido') { llegoPara(c, r, actor); emitir(); return {}; }
    x.cantidad += p.cantidad;
    log(actor, 'Entró reposición al stock', `${x.pieza} × ${p.cantidad} · ${p.proveedor} · quedan ${x.cantidad}`);
    emitir();
    return {};
  }

  /* ---------- Repuestos de cada reparación: se corrobora el stock y lo que no hay se pide ---------- */
  const EN_OBRA = ['ingresado', 'diagnostico', 'presupuesto', 'repuesto', 'reparacion', 'prueba'];
  const lineaRep = (c, id) => (c && c.taller && c.taller.repuestos.find(r => r.id === id)) || null;
  const conCargoPendiente = c => c.cobertura !== 'garantia' && !c.taller.sinCargo && (!c.taller.presupuesto || c.taller.presupuesto.respuesta !== 'aprobado');
  const hayPara = (c, r) => { const x = buscarStock(r.pieza, equipo(c.equipoId).modelo); return { stock: x, hay: x ? Math.max(0, disponible(x)) : 0 }; };
  function sumarRepuesto(casoId, d, actor) {
    const c = caso(casoId), no = exigirTaller(c, EN_OBRA), pieza = String(d.pieza || '').trim(), cantidad = entero(d.cantidad || 1, 1, 99);
    if (no) return error(no);
    if (!pieza) return error('Indicá qué repuesto hace falta.');
    if (cantidad === null) return error('La cantidad es un número entre 1 y 99.');
    const nombre = PIEZAS.find(p => U.clave(p) === U.clave(pieza)) || pieza, ya = c.taller.repuestos.find(r => r.estado === 'falta' && U.clave(r.pieza) === U.clave(nombre));
    if (ya) ya.cantidad += cantidad; else c.taller.repuestos.push({ id: nuevoId('rp'), pieza: nombre, cantidad, estado: 'falta', stockId: '', casoId: '', proveedor: '', eta: '', enCamino: false, quien: actor.nombre, fecha: ahora() });
    log(actor, 'Anotó un repuesto para la reparación', `${nombre} × ${cantidad}`, refC(c));
    emitir();
    return {};
  }
  function reservarRepuesto(casoId, lineaId, actor) {
    const c = caso(casoId), r = lineaRep(c, lineaId);
    if (!r || r.estado !== 'falta') return error('Ese repuesto ya no está pendiente.');
    const { stock: x, hay } = hayPara(c, r);
    if (hay <= 0) return error('No hay en stock: hacé el pedido.');
    const toma = Math.min(hay, r.cantidad);
    if (toma < r.cantidad) c.taller.repuestos.push(Object.assign({}, r, { id: nuevoId('rp'), cantidad: r.cantidad - toma }));
    Object.assign(r, { cantidad: toma, estado: 'reservado', stockId: x.id, quien: actor.nombre, fecha: ahora() });
    log(actor, 'Reservó un repuesto del stock', `${r.pieza} × ${toma} · ${x.ubicacion}`, refC(c));
    emitir();
    return { toma };
  }
  function reservarTodo(casoId, actor) {
    const c = caso(casoId);
    let n = 0;
    c.taller.repuestos.filter(r => r.estado === 'falta').forEach(r => { if (hayPara(c, r).hay > 0 && !reservarRepuesto(casoId, r.id, actor).error) n++; });
    return { n };
  }
  /* d.a: 'hancolor' abre un caso de repuesto enlazado (garantía o compra); 'proveedor' queda anotado acá */
  function pedirRepuestoTaller(casoId, lineaId, d, actor) {
    const c = caso(casoId), no = exigirTaller(c, EN_OBRA), r = lineaRep(c, lineaId);
    if (no) return error(no);
    if (!r || r.estado !== 'falta') return error('Ese repuesto ya está pedido o reservado.');
    let numero = '';
    if (d.a === 'proveedor') {
      const proveedor = String(d.proveedor || '').trim();
      if (!proveedor) return error('Anotá a qué proveedor se lo pedís.');
      if (d.eta && d.eta < ahora().slice(0, 10)) return error('La llegada estimada no puede ser anterior a hoy.');
      Object.assign(r, { estado: 'pedido', proveedor, eta: d.eta || '', quien: actor.nombre, fecha: ahora() });
      log(actor, 'Pidió un repuesto a un proveedor', `${r.pieza} × ${r.cantidad} · ${proveedor}${d.eta ? ` · llega ${U.fecha(d.eta)}` : ''}`, refC(c));
    } else {
      const desc = String(d.descripcion || '').trim();
      if (!desc) return error('Describí la falla: es lo que lee HanColor si reclamás la garantía.');
      const n = crearCaso({ tipo: 'repuesto', clienteId: c.clienteId, equipoId: c.equipoId, contactoId: c.contactoId, pieza: r.pieza, descripcion: `${desc}${r.cantidad > 1 ? ` Hacen falta ${r.cantidad} unidades.` : ''}`, canal: 'taller', origenId: c.id }, actor);
      if (n.error) return n;
      numero = n.caso.numero;
      anotarDiag(c, textoDiag(c, d) || desc, actor);
      Object.assign(r, { estado: 'pedido', casoId: n.caso.id, proveedor: 'HanColor', quien: actor.nombre, fecha: ahora() });
      log(actor, 'Pidió un repuesto para el taller', `${r.pieza} × ${r.cantidad} → ${numero}`, refC(c));
    }
    if (['diagnostico', 'reparacion'].includes(c.estado) && !conCargoPendiente(c)) pasarA(c, 'repuesto', actor, `${r.pieza} × ${r.cantidad}`);
    emitir();
    return { numero };
  }
  const llegoPara = (c, r, actor) => {
    if (r.estado === 'pedido' && abierto(c) && c.estado !== 'listo') {
      Object.assign(r, { estado: 'llego', fecha: ahora() });
      const faltan = c.taller.repuestos.filter(y => y.estado === 'pedido');
      log(actor, 'Llegó un repuesto para el taller', `${r.pieza} × ${r.cantidad}`, refC(c));
      novedad(c, `Llegó ${r.pieza} para ${c.numero}${faltan.length ? `. Falta ${faltan.map(y => y.pieza).join(', ')}` : ': ya están todos los repuestos'}`);
    } else if (r.estado === 'pedido' || r.enCamino) {
      Object.assign(r, { estado: 'liberado', enCamino: false, fecha: ahora() });
      sumarStock(r.pieza, r.cantidad, (equipo(c.equipoId) || {}).modelo, `sobró de ${c.numero}`, actor, refC(c));
    }
  };
  function recibirRepuestoTaller(casoId, lineaId, actor) {
    const c = caso(casoId), r = lineaRep(c, lineaId);
    if (!r || (r.estado !== 'pedido' && !r.enCamino)) return error('Ese repuesto no está en camino.');
    if (r.casoId) return error(`Esta pieza viene en ${r.casoId}: registrá la llegada en ese caso.`);
    const p = r.reposicionId && db.reposiciones.find(y => y.id === r.reposicionId);
    if (p && p.estado !== 'recibido') Object.assign(p, { estado: 'recibido', recibido: ahora() });
    llegoPara(c, r, actor);
    emitir();
    return {};
  }
  const soltar = (c, r, actor, motivo) => {
    const antes = r.estado;
    if (antes === 'llego' || antes === 'usado') sumarStock(r.pieza, r.cantidad, equipo(c.equipoId).modelo, motivo, actor, refC(c), r.stockId);
    r.enCamino = antes === 'pedido';
    Object.assign(r, { estado: 'liberado', quien: actor.nombre, fecha: ahora() });
    log(actor, antes === 'usado' ? 'Devolvió un repuesto al stock' : 'Soltó un repuesto', `${r.pieza} × ${r.cantidad} · ${motivo}${r.enCamino ? ' · cuando llegue va al stock' : ''}`, refC(c));
  };
  function liberarRepuesto(casoId, lineaId, actor) {
    const c = caso(casoId), r = lineaRep(c, lineaId);
    if (!c || !abierto(c)) return error('El equipo ya se entregó.');
    if (!r || r.estado === 'liberado') return error('Ese repuesto ya está suelto.');
    soltar(c, r, actor, r.estado === 'usado' ? 'no se usó en la reparación' : 'no hizo falta');
    emitir();
    return {};
  }

  /* ---------- Presupuesto por renglones, con versiones ---------- */
  const TIPOS_LINEA = { mano: 'Mano de obra', repuesto: 'Repuesto', otro: 'Otro' };
  const VALOR_HORA = 25; // USD por hora de taller, de ejemplo. TODO: confirmar con Ricser
  const VALIDEZ = 10;
  const CONDICIONES = 'Precios en USD más IVA. La reparación empieza cuando lo aprobás.';
  const subtotal = x => Math.round((Number(x.cantidad) || 0) * (Number(x.unitario) || 0) * 100) / 100;
  const totalPresupuesto = lineas => Math.round(lineas.reduce((n, x) => n + subtotal(x), 0) * 100) / 100;
  const textoLinea = x => `${x.detalle}${x.tipo === 'mano' ? ` (${U.num(x.cantidad)} h)` : Number(x.cantidad) !== 1 ? ` × ${U.num(x.cantidad)}` : ''}`;
  const nombrePresupuesto = p => `${p.numero}${p.version > 1 ? ` v${p.version}` : ''}`;
  const nuevaLinea = (tipo, o = {}) => Object.assign({ id: nuevoId('l'), tipo, detalle: tipo === 'mano' ? 'Mano de obra' : '', cantidad: 1, unitario: tipo === 'mano' ? VALOR_HORA : '' }, o);
  const lineasDeRepuestos = c => {
    const modelo = equipo(c.equipoId).modelo, juntas = new Map();
    c.taller.repuestos.filter(r => r.estado !== 'liberado').forEach(r => juntas.set(r.pieza, (juntas.get(r.pieza) || 0) + r.cantidad));
    return [...juntas.entries()].map(([pieza, cantidad]) => nuevaLinea('repuesto', { detalle: pieza, cantidad, unitario: (buscarStock(pieza, modelo) || {}).precio || '' }));
  };
  /* El borrador se guarda mientras se escribe, sin registro: en el historial queda cada versión que se manda */
  function empezarPresupuesto(casoId, actor) {
    const c = caso(casoId), no = exigirTaller(c, EN_OBRA);
    if (no) return error(no);
    const p = c.taller.presupuesto;
    c.taller.borrador = { lineas: p ? p.lineas.map(x => nuevaLinea(x.tipo, { detalle: x.detalle, cantidad: x.cantidad, unitario: x.unitario })) : [nuevaLinea('mano'), ...lineasDeRepuestos(c)], condiciones: p ? p.condiciones : CONDICIONES, validez: VALIDEZ };
    emitir();
    return {};
  }
  /* Silencioso: se llama en cada tecla y la pantalla solo actualiza los totales */
  function editarPresupuesto(casoId, lineaId, campo, valor) {
    const b = (caso(casoId) || { taller: {} }).taller.borrador;
    if (!b) return 0;
    const x = lineaId ? b.lineas.find(l => l.id === lineaId) : b;
    if (x && ['tipo', 'detalle', 'cantidad', 'unitario', 'condiciones', 'validez'].includes(campo)) x[campo] = ['cantidad', 'unitario'].includes(campo) ? String(valor).replace(',', '.') : valor;
    return totalPresupuesto(b.lineas);
  }
  function lineaPresupuesto(casoId, accion, dato) {
    const c = caso(casoId), b = c && c.taller && c.taller.borrador;
    if (!b) return error('Primero empezá el presupuesto.');
    if (accion === 'sumar') b.lineas.push(nuevaLinea(dato));
    if (accion === 'quitar') b.lineas = b.lineas.filter(l => l.id !== dato);
    if (accion === 'repuestos') lineasDeRepuestos(c).filter(n => !b.lineas.some(l => l.tipo === 'repuesto' && U.clave(l.detalle) === U.clave(n.detalle))).forEach(n => b.lineas.push(n));
    if (accion === 'descartar') c.taller.borrador = null;
    emitir();
    return {};
  }
  const fijarPrecio = (c, monto, actor) => {
    if (c.costos.precio === monto) return;
    log(actor, 'Actualizó los costos', `Precio ${U.usd(c.costos.precio)} → ${U.usd(monto)}`, refC(c));
    c.costos = { costo: c.costos.costo, precio: monto };
  };
  /* Lo que se va escribiendo se guarda cada tanto, para no perderlo. No es historial */
  const limpiarBorrador = b => (b && Array.isArray(b.lineas) ? { condiciones: String(b.condiciones || '').slice(0, 500), validez: b.validez,
    lineas: b.lineas.slice(0, 60).filter(x => TIPOS_LINEA[x.tipo]).map(x => ({ id: String(x.id || nuevoId('l')), tipo: x.tipo, detalle: String(x.detalle || '').slice(0, 200), cantidad: x.cantidad, unitario: x.unitario })) } : null);
  function guardarBorrador(casoId, borrador, actor) {
    const c = caso(casoId), no = exigirTaller(c, EN_OBRA);
    if (no) return error(no);
    c.taller.borrador = limpiarBorrador(borrador);
    emitir();
    return {};
  }
  function presupuestar(casoId, d, actor) {
    const c = caso(casoId), no = exigirTaller(c, ['diagnostico', 'presupuesto', 'repuesto', 'reparacion', 'prueba']);
    if (no) return error(no);
    const t = textoDiag(c, d), b = limpiarBorrador(d.borrador) || c.taller.borrador;
    if (!t) return error('Escribí el diagnóstico técnico antes de mandar el presupuesto.');
    if (!b || !b.lineas.length) return error('Sumá al menos un renglón: mano de obra, repuestos u otro gasto.');
    const lineas = b.lineas.map(x => ({ tipo: x.tipo, detalle: String(x.detalle || '').trim(), cantidad: Number(x.cantidad) || 0, unitario: Number(x.unitario) || 0 }));
    const mala = lineas.findIndex(x => !x.detalle || !(x.cantidad > 0) || (x.tipo === 'otro' ? !x.unitario : !(x.unitario > 0)));
    if (mala >= 0) return error(`Completá el renglón ${mala + 1}: detalle, cantidad y precio.`);
    const monto = totalPresupuesto(lineas), validez = entero(b.validez, 1, 90);
    if (!(monto > 0)) return error('El total tiene que ser mayor a cero.');
    if (validez === null) return error('La validez es de 1 a 90 días.');
    anotarDiag(c, t, actor);
    const previas = c.taller.presupuestos;
    const p = { numero: previas.length ? previas[0].numero : `PRE-${ahora().slice(0, 4)}-${String(++db.contadores.presupuesto).padStart(4, '0')}`, version: previas.length + 1, lineas: lineas.map(x => Object.freeze(x)), condiciones: String(b.condiciones || '').trim(),
      vence: U.iso(new Date(instante() + validez * 864e5)).slice(0, 10), monto, detalle: lineas.map(x => x.detalle).join(', '), enviado: ahora(), respuesta: 'pendiente', quien: '', fecha: '', nota: '' };
    if (c.taller.presupuesto && c.taller.presupuesto.respuesta === 'pendiente') c.taller.presupuesto.respuesta = 'reemplazado';
    previas.push(p); c.taller.presupuesto = p; c.taller.borrador = null;
    fijarPrecio(c, monto, actor);
    const texto = `${nombrePresupuesto(p)}: ${U.usd(monto)} · ${p.detalle}`;
    if (c.estado === 'presupuesto') { log(actor, 'Armó una versión nueva del presupuesto', texto, refC(c)); pedirAvisoCliente(c); } else pasarA(c, 'presupuesto', actor, texto);
    emitir();
    return { presupuesto: p };
  }
  const haciaObra = c => (c.taller.repuestos.some(r => r.estado === 'pedido') ? 'repuesto' : 'reparacion');
  /* Lo último que el cliente aprobó antes de esta versión: si rechaza un adicional, la reparación sigue con eso */
  const aprobadoAntes = c => c.taller.presupuestos.filter(p => p.respuesta === 'aprobado' && p.version !== c.taller.presupuesto.version).pop() || null;
  function responderPresupuesto(casoId, aprobado, d, actor) {
    const c = caso(casoId), no = exigirTaller(c, ['presupuesto']);
    if (no) return error(no);
    const quien = String(d.quien || '').trim(), nota = String(d.nota || '').trim(), p = c.taller.presupuesto;
    if (!quien) return error('Anotá quién respondió el presupuesto.');
    Object.assign(p, { respuesta: aprobado ? 'aprobado' : 'rechazado', quien, nota, fecha: ahora() });
    log(actor, aprobado ? 'Anotó la aprobación del presupuesto' : 'Anotó que no aprobaron el presupuesto', [`${nombrePresupuesto(p)} · ${U.usd(p.monto)}`, quien, nota].filter(Boolean).join(' · '), refC(c));
    const antes = aprobado ? null : aprobadoAntes(c);
    if (aprobado) pasarA(c, haciaObra(c), actor);
    else if (antes) {
      c.taller.presupuesto = antes;
      fijarPrecio(c, antes.monto, actor);
      pasarA(c, haciaObra(c), actor, `Sigue con lo ya aprobado: ${nombrePresupuesto(antes)}, ${U.usd(antes.monto)}`);
    } else {
      c.taller.sinReparar = true;
      c.taller.repuestos.filter(r => ['falta', 'reservado', 'pedido', 'llego'].includes(r.estado)).forEach(r => soltar(c, r, actor, 'no aprobaron el presupuesto'));
      pasarA(c, 'listo', actor, 'Se retira sin reparar');
    }
    emitir();
    return {};
  }
  /* d.sinCargo: se repara sin presupuesto aunque no entre en garantía */
  function repararTaller(casoId, d, actor) {
    const c = caso(casoId), no = exigirTaller(c, ['diagnostico', 'repuesto', 'prueba', 'listo']);
    if (no) return error(no);
    const t = textoDiag(c, d), pendiente = conCargoPendiente(c);
    if (!t) return error('Escribí el diagnóstico técnico antes de reparar.');
    if (pendiente && !d.sinCargo) return error('Es con cargo: mandá el presupuesto y esperá la aprobación, o marcá que se repara sin cargo.');
    anotarDiag(c, t, actor);
    if (pendiente) { c.taller.sinCargo = true; log(actor, 'Autorizó la reparación sin cargo', 'Sin presupuesto aprobado', refC(c)); }
    c.taller.sinReparar = false;
    pasarA(c, c.estado === 'diagnostico' ? haciaObra(c) : 'reparacion', actor, String(d.nota || '').trim());
    emitir();
    return {};
  }

  /* Desde "Listo": si no había aprobado el presupuesto y cambió de idea, vuelve a diagnóstico para mandarle otro */
  function retomarTaller(casoId, actor) {
    const c = caso(casoId), no = exigirTaller(c, ['listo']);
    if (no) return error(no);
    if (!c.taller.sinReparar) return repararTaller(casoId, { nota: 'Vuelve a reparación antes de entregarlo' }, actor);
    c.taller.sinReparar = false;
    pasarA(c, 'diagnostico', actor, 'El cliente retoma el trabajo: hay que presupuestarlo de nuevo');
    emitir();
    return {};
  }

  /* ---------- Quién hizo la reparación: queda con fecha, horas y repuestos usados ---------- */
  const reparadores = c => {
    const h = new Map();
    ((c.taller || {}).reparaciones || []).forEach(r => h.set(r.tecnicoId, (h.get(r.tecnicoId) || 0) + r.horas));
    return [...h.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => nombreTecnico(id));
  };
  /* Los que quedaron puestos en esa reparación: si después se devolvió uno al depósito, ya no cuenta como cambiado */
  const repuestosDe = (c, reparacion) => reparacion.repuestos.filter(x => !x.id || c.taller.repuestos.some(r => r.id === x.id && r.estado === 'usado'));
  const repuestosAbiertos = c => c.taller.repuestos.filter(r => ['falta', 'pedido', 'reservado', 'llego'].includes(r.estado));
  function anotarReparacion(casoId, d, actor) {
    const c = caso(casoId), no = exigirTaller(c, ['repuesto', 'reparacion', 'prueba']);
    if (no) return error(no);
    const t = usuario(d.tecnico), trabajo = String(d.trabajo || '').trim(), horas = Number(String(d.horas || '').replace(',', '.')), hoy = ahora().slice(0, 10), fecha = d.fecha || hoy;
    if (!t || t.rol !== 'Técnico') return error('Elegí qué técnico hizo la reparación.');
    if (!trabajo) return error('Escribí qué hizo: queda en el historial del equipo.');
    if (!(horas > 0 && horas <= 24)) return error('Poné las horas que llevó, por ejemplo 1,5.');
    if (fecha > hoy || fecha < c.taller.ingreso.slice(0, 10)) return error('La fecha va desde que entró el equipo hasta hoy.');
    const usados = c.taller.repuestos.filter(r => (d.repuestos || []).includes(r.id) && ['reservado', 'llego'].includes(r.estado));
    usados.forEach(r => {
      const x = r.estado === 'reservado' && stockDe(r.stockId);
      if (x) { x.cantidad = Math.max(0, x.cantidad - r.cantidad); log(actor, 'Salida de stock', `${r.pieza} × ${r.cantidad} para ${c.numero} · quedan ${x.cantidad}`, refC(c)); }
      Object.assign(r, { estado: 'usado', quien: t.nombre, fecha: `${fecha}T12:00:00` });
    });
    c.taller.reparaciones.push(Object.freeze({ id: nuevoId('tr'), tecnicoId: t.id, fecha, horas: Math.round(horas * 100) / 100, trabajo, repuestos: usados.map(r => ({ id: r.id, pieza: r.pieza, cantidad: r.cantidad })), anoto: actor.nombre, anotado: ahora() }));
    log(actor, 'Anotó quién reparó', `${t.nombre} · ${U.num(horas)} h · ${trabajo}${usados.length ? ` · usó ${usados.map(r => `${r.pieza} × ${r.cantidad}`).join(', ')}` : ''}`, refC(c));
    emitir();
    return {};
  }
  function probarTaller(casoId, actor) {
    const c = caso(casoId), no = exigirTaller(c, ['reparacion']);
    if (no) return error(no);
    if (!c.taller.reparaciones.length) return error('Anotá qué técnico hizo la reparación antes de pasar a prueba.');
    pasarA(c, 'prueba', actor);
    emitir();
    return {};
  }
  function terminarTaller(casoId, d, actor) {
    const c = caso(casoId), no = exigirTaller(c, ['reparacion', 'prueba']);
    if (no) return error(no);
    if (!c.taller.reparaciones.length) return error('Anotá qué técnico hizo la reparación antes de terminar.');
    const quedan = repuestosAbiertos(c);
    if (quedan.length) return error(`Falta definir: ${quedan.map(r => `${r.pieza} (${ESTADO_REP[r.estado][0].toLowerCase()})`).join(', ')}. Marcalos como usados en la reparación o soltalos.`);
    const t = String(d.trabajo || '').trim() || c.taller.reparaciones.map(r => r.trabajo).join(' ');
    c.taller.trabajo = t; c.taller.sinReparar = false;
    pasarA(c, 'listo', actor, `Reparó ${reparadores(c).join(' y ')} · ${t}`);
    emitir();
    return {};
  }
  function cambiarPromesa(casoId, fecha, motivo, actor) {
    const c = caso(casoId), m = String(motivo || '').trim();
    const no = !c || c.tipo !== 'taller' || !abierto(c) || c.estado === 'listo' ? 'Este equipo no tiene una entrega pendiente.' : !fecha ? 'Elegí la fecha prometida.' : fechaPasada(fecha);
    if (no) return error(no);
    const antes = c.taller.prometido;
    if (fecha === antes) return {};
    if (antes && !m) return error('Contá por qué cambia la fecha: el cliente lo va a preguntar.');
    log(actor, antes ? 'Cambió la fecha de entrega' : 'Prometió la fecha de entrega', `${antes ? U.fecha(antes) + ' → ' : ''}${U.fecha(fecha)}${m ? ' · ' + m : ''}`, refC(c));
    c.taller.prometido = fecha; c.taller.prometidoInicial = c.taller.prometidoInicial || fecha;
    c.avisoCliente = { desde: ahora(), motivo: antes ? 'Nueva fecha de entrega' : 'Fecha de entrega' };
    emitir();
    return {};
  }
  /* Quién tiene el equipo en el banco. Mientras está en el taller se puede pasar a otro técnico: él lo ve en su portal */
  const EN_BANCO = ['diagnostico', 'presupuesto', 'repuesto', 'reparacion', 'prueba'];
  function asignarTaller(casoId, tecnicoId, actor) {
    const c = caso(casoId), no = exigirTaller(c, EN_BANCO);
    if (no) return error(no);
    const t = usuario(tecnicoId);
    if (!t || t.rol !== 'Técnico' || t.activo === false) return error('Elegí el técnico.');
    if (t.id === c.tecnicoId) return {};
    log(actor, 'Cambió el técnico del taller', `${nombreTecnico(c.tecnicoId) || 'Sin técnico'} → ${t.nombre}`, refC(c));
    c.tecnicoId = t.id;
    emitir();
    return {};
  }
  /* El técnico anota lo que encontró o lo que hizo. Coordinación lo ve en el caso y lo usa para el diagnóstico o el presupuesto */
  function notaTaller(casoId, texto, actor) {
    const c = caso(casoId), no = exigirTaller(c, [...EN_BANCO, 'listo']), t = String(texto || '').trim();
    if (no) return error(no);
    if (!t) return error('Escribí qué encontraste o qué hiciste.');
    c.observaciones.push(Object.freeze({ fecha: ahora(), quien: actor.nombre, texto: t }));
    log(actor, 'Anotó en el taller', t, refC(c));
    novedad(c, `${actor.nombre} anotó en el taller: ${t.length > 120 ? t.slice(0, 117) + '…' : t}`);
    emitir();
    return {};
  }
  /* ---------- Técnico a cargo: Coordinación lo cambia cuando haga falta y queda en el historial ---------- */
  const REASIGNABLE = { visita: ['asignada', 'en_sitio'], remoto: ['agendado'], taller: EN_BANCO };
  function reasignarTecnico(casoId, tecnicoId, actor) {
    const c = caso(casoId), estados = c && REASIGNABLE[c.tipo];
    if (!estados) return error('Este caso no tiene un técnico a cargo.');
    const no = exigir(c, estados);
    if (no) return error(no);
    const t = usuario(tecnicoId);
    if (!t || t.rol !== 'Técnico' || t.activo === false) return error('Elegí el técnico.');
    if (t.id === c.tecnicoId) return error(`${t.nombre} ya está a cargo.`);
    log(actor, 'Reasignó el técnico', `${nombreTecnico(c.tecnicoId) || 'Sin técnico'} → ${t.nombre}`, refC(c));
    c.tecnicoId = t.id;
    if (c.tipo !== 'taller') pedirAvisoCliente(c);
    emitir();
    return {};
  }

  /* ---------- Registro gráfico: cómo encontró el técnico el equipo y cómo lo dejó. Solo lo ve Ricser ---------- */
  const ETAPAS = { antes: 'Estado inicial', despues: 'Estado final' };
  const conTecnico = c => !!c && ['visita', 'remoto', 'taller'].includes(c.tipo);
  function cargarFotos(casoId, etapa, archivos, actor) {
    const c = caso(casoId);
    if (!conTecnico(c) || !abierto(c)) return error('Ese servicio ya no está abierto.');
    if (!ETAPAS[etapa]) return error('Elegí si son fotos del estado inicial o del final.');
    const fotos = (archivos || []).filter(a => a.tipo === 'foto' || a.tipo === 'video');
    if (!fotos.length) return error('Elegí al menos una foto.');
    fotos.forEach(a => c.adjuntos.push({ id: nuevoId('f'), nombre: a.nombre, tipo: a.tipo, mime: a.mime || '', tamano: a.tamano, ruta: a.ruta || '', quien: actor.nombre, rol: actor.rol, fecha: ahora(), cliente: false, fabrica: false, etapa }));
    log(actor, `Cargó fotos del ${ETAPAS[etapa].toLowerCase()}`, U.plural(fotos.length, 'archivo', 'archivos'), refC(c));
    emitir();
    return {};
  }

  /* ---------- Cierre técnico: el técnico termina y Coordinación hace la devolución al cliente y archiva ---------- */
  function cerrarCasoTecnico(casoId, d, actor) {
    const c = caso(casoId), resumen = String(d.resumen || '').trim();
    if (!conTecnico(c)) return error('No encontramos el servicio.');
    if (!resumen) return error('Escribí qué hiciste y cómo quedó el equipo.');
    if (c.tipo === 'visita') return cargarInforme(casoId, { observaciones: resumen, operacion: d.operacion, archivos: d.archivos, finalizar: true }, actor);
    if (c.tipo === 'remoto') {
      const no = exigir(c, ['agendado']);
      if (no) return error(no);
      c.observaciones.push(Object.freeze({ fecha: ahora(), quien: actor.nombre, texto: resumen }));
      log(actor, 'Cerró el soporte remoto', resumen, refC(c));
      pasarA(c, 'realizado', actor, 'Cierre técnico');
      novedad(c, `${actor.nombre} cerró el soporte remoto ${c.numero}: falta la devolución al cliente`);
      emitir();
      return {};
    }
    const no = exigirTaller(c, EN_BANCO);
    if (no) return error(no);
    if (c.taller.cierreTecnico) return error('Ya cerraste este trabajo.');
    c.taller.cierreTecnico = { quien: actor.nombre, tecnicoId: actor.id, fecha: ahora(), resumen };
    c.observaciones.push(Object.freeze({ fecha: ahora(), quien: actor.nombre, texto: `Cierre técnico: ${resumen}` }));
    log(actor, 'Cerró el trabajo del taller', resumen, refC(c));
    novedad(c, `${actor.nombre} terminó el trabajo de ${c.numero}: falta revisarlo y avisar al cliente`);
    emitir();
    return {};
  }

  /* ---------- Reporte de garantía del técnico: nace derivado y llega a la vez a Coordinación y a HanColor ---------- */
  function validarGarantia(casoId, d) {
    const v = caso(casoId);
    if (!conTecnico(v) || !abierto(v) || !v.equipoId) return 'El reporte sale de un servicio activo con un equipo.';
    if (!String(d.pieza || '').trim()) return 'Indicá la pieza.';
    if (!String(d.motivo || '').trim()) return 'Escribí el motivo del reclamo.';
    if (!String(d.falla || '').trim()) return 'Describí la falla: es lo que lee HanColor.';
    const h = revisarPrivacidad(`${d.pieza}\n${d.falla}`, v.clienteId);
    return h.length ? frasePrivacidad(h) : '';
  }
  function reportarGarantia(casoId, d, actor) {
    const falta = validarGarantia(casoId, d);
    if (falta) return error(falta);
    const v = caso(casoId), pieza = String(d.pieza).trim(), falla = String(d.falla).trim(), motivoTxt = String(d.motivo).trim();
    const r = crearCaso({ tipo: 'repuesto', clienteId: v.clienteId, equipoId: v.equipoId, contactoId: v.contactoId, pieza, descripcion: `${motivoTxt}\n${falla}`, archivos: d.archivos, canal: 'tecnico', origenId: v.id }, actor);
    if (r.error) return r;
    const n = caso(r.caso.id), der = derivar(n.id, { pieza, descripcion: falla, adjuntos: n.adjuntos.map(a => a.id) }, actor);
    if (der.error) return der;
    log(actor, 'Reportó una garantía', `${pieza} → ${n.numero}`, refC(v));
    novedad(n, `${actor.nombre} reportó una garantía por ${pieza} (${n.numero}): ya está en HanColor`);
    emitir();
    return { caso: n };
  }

  /* ---------- Número del caso de garantía que da HanColor: queda en el caso y va en el WhatsApp al cliente ---------- */
  function cargarReclamo(casoId, numero, actor) {
    const c = caso(casoId), n = String(numero || '').trim();
    if (!c || !c.fabrica) return error('Ese caso no está en HanColor.');
    if (!n) return error('Escribí el número de garantía que dio HanColor.');
    if (n === c.fabrica.reclamo) return {};
    log(actor, 'Cargó el número de garantía de HanColor', `${c.fabrica.reclamo ? `${c.fabrica.reclamo} → ` : ''}${n}`, refC(c));
    c.fabrica.reclamo = n;
    pedirAvisoCliente(c);
    emitir();
    return {};
  }

  /* ---------- Pedido de repuestos a HanColor (compra, no garantía): la fábrica lo ve en su portal y lo despacha ---------- */
  const HANCOLOR = 'HanColor';
  const esHanColor = p => !!p && U.clave(p.proveedor) === U.clave(HANCOLOR);
  function pedirAHanColor(casoId, lineaId, actor) {
    const c = caso(casoId), no = exigirTaller(c, EN_OBRA), r = lineaRep(c, lineaId);
    if (no) return error(no);
    if (!r || r.estado !== 'falta') return error('Ese repuesto ya está pedido o reservado.');
    const modelo = equipo(c.equipoId).modelo;
    let x = buscarStock(r.pieza, modelo);
    if (!x) { x = { id: nuevoId('s'), pieza: r.pieza, modelos: [modelo], cantidad: 0, minimo: 0, ubicacion: 'Sin ubicar', precio: 0 }; db.stock.push(x); }
    const p = { id: nuevoId('re'), stockId: x.id, cantidad: r.cantidad, proveedor: HANCOLOR, eta: '', pedido: ahora(), quien: actor.nombre, estado: 'pedido', recibido: '', casoId: c.id, lineaId: r.id, guia: '', transportista: '', despachado: '' };
    db.reposiciones.push(p);
    Object.assign(r, { estado: 'pedido', proveedor: HANCOLOR, eta: '', quien: actor.nombre, fecha: ahora(), reposicionId: p.id });
    log(actor, 'Pidió un repuesto a HanColor', `${r.pieza} × ${r.cantidad}`, refC(c));
    emitir();
    return {};
  }
  function despacharPedido(id, d, actor) {
    const p = db.reposiciones.find(y => y.id === id), x = p && stockDe(p.stockId);
    if (!esHanColor(p)) return error('No encontramos ese pedido.');
    if (p.estado !== 'pedido') return error('Ese pedido ya está despachado.');
    const guia = String(d.guia || '').trim();
    if (!guia) return error('Cargá el número de guía.');
    if (d.eta && d.eta < ahora().slice(0, 10)) return error('La llegada estimada no puede ser anterior a hoy.');
    Object.assign(p, { estado: 'despachado', guia, transportista: String(d.transportista || '').trim(), eta: d.eta || p.eta, despachado: ahora() });
    log(actor, 'HanColor despachó un pedido de repuestos', `${x ? x.pieza : 'Repuesto'} × ${p.cantidad} · guía ${guia}`, p.casoId ? { casoId: p.casoId } : {});
    emitir();
    return {};
  }

  /* ---------- Consultas entre técnicos: solo las lee el equipo técnico. Llevan el modelo y la falla, nunca el cliente ---------- */
  const consultaTec = id => db.consultasTec.find(q => q.id === id) || null;
  const respuestasDe = id => db.respuestasTec.filter(r => r.consultaId === id).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const corto = t => (t.length > 120 ? t.slice(0, 117) + '…' : t);
  function abrirConsultaTec(d, actor) {
    const texto = String(d.texto || '').trim(), c = d.casoId ? caso(d.casoId) : null;
    if (d.casoId && !c) return error('No encontramos ese servicio.');
    if (!texto) return error('Escribí la consulta.');
    const e = c && c.equipoId ? equipo(c.equipoId) : null;
    db.consultasTec.push({ id: nuevoId('q'), casoId: c ? c.id : '', modelo: e ? e.modelo : String(d.modelo || '').trim(), pieza: c ? c.pieza || '' : '', texto, resuelta: false, quien: actor.nombre, quienId: actor.id, fecha: ahora() });
    log(actor, 'Abrió una consulta entre técnicos', corto(texto), c ? refC(c) : {});
    emitir();
    return {};
  }
  function responderConsultaTec(id, texto, actor) {
    const q = consultaTec(id), t = String(texto || '').trim();
    if (!q) return error('No encontramos la consulta.');
    if (!t) return error('Escribí la respuesta.');
    db.respuestasTec.push({ id: nuevoId('qa'), consultaId: q.id, texto: t, quien: actor.nombre, quienId: actor.id, fecha: ahora() });
    log(actor, 'Respondió una consulta entre técnicos', corto(t), q.casoId ? { casoId: q.casoId } : {});
    emitir();
    return {};
  }
  function resolverConsultaTec(id, actor) {
    const q = consultaTec(id);
    if (!q) return error('No encontramos la consulta.');
    if (q.quienId !== actor.id) return error('Solo quien hizo la consulta la marca como resuelta.');
    if (q.resuelta) return {};
    q.resuelta = true;
    log(actor, 'Marcó resuelta una consulta entre técnicos', corto(q.texto), q.casoId ? { casoId: q.casoId } : {});
    emitir();
    return {};
  }
  function ubicarTaller(casoId, ubicacion, actor) {
    const c = caso(casoId), u = String(ubicacion || '').trim();
    if (!c || c.tipo !== 'taller' || !abierto(c)) return error('Ese equipo no está en el taller.');
    if (!u) return error('Escribí dónde queda el equipo.');
    if (u === c.taller.ubicacion) return {};
    log(actor, 'Movió el equipo en el taller', `${c.taller.ubicacion} → ${u}`, refC(c));
    c.taller.ubicacion = u;
    emitir();
    return {};
  }
  function entregarTaller(casoId, d, actor) {
    const c = caso(casoId), no = exigirTaller(c, ['listo']);
    if (no) return error(no);
    const quien = String(d.quien || '').trim(), nota = String(d.nota || '').trim();
    const dev = c.taller.accesorios.filter(x => (d.accesorios || []).includes(x)), faltan = c.taller.accesorios.filter(x => !dev.includes(x));
    if (!quien) return error('Anotá quién retira el equipo.');
    if (!RESULTADOS[d.resultado]) return error('Indicá cómo sale el equipo.');
    if (faltan.length && !nota) return error(`No marcaste: ${faltan.join(', ')}. Si no se devuelve, aclaralo en la nota.`);
    if (!d.conforme) return error('Falta la conformidad de quien retira.');
    c.taller.retiro = { fecha: ahora(), quien, accesorios: dev, nota, conforme: true, resultado: d.resultado };
    const e = equipo(c.equipoId);
    if (d.resultado !== 'sin-reparar' && e.operacion !== d.resultado) { log(actor, 'Actualizó el equipo', `Estado operativo: ${e.operacion} → ${d.resultado}`, refC(c)); e.operacion = d.resultado; }
    log(actor, 'Entregó el equipo', [`Retiró ${quien}`, RESULTADOS[d.resultado], dev.length ? `con ${dev.join(', ')}` : 'sin accesorios', nota].filter(Boolean).join(' · '), refC(c));
    pasarA(c, 'entregado', actor);
    c.resolucion = c.taller.trabajo || RESULTADOS[d.resultado]; c.cerrado = ahora(); c.avisoCliente = null;
    pasarA(c, 'cerrado', actor, c.resolucion);
    emitir();
    return {};
  }

  /* ---------- Fuera de horario ---------- */
  function registrarConsulta(clienteId, contactoId, texto, actor) {
    const t = String(texto || '').trim();
    if (!t) return error('Escribí tu consulta.');
    const q = { id: nuevoId('q'), recibida: ahora(), clienteId, contactoId, texto: t, estado: 'pendiente' };
    db.consultas.push(q);
    log(actor, 'Dejó una consulta fuera de horario', t, { clienteId });
    db.novedades.push({ id: nuevoId('n'), fecha: ahora(), casoId: '', clienteId, coordinadorId: cliente(clienteId).coordinadorId, texto: `${esPrioridad(clienteId) ? 'Cliente prioridad · ' : ''}Consulta fuera de horario de ${cliente(clienteId).nombre}`, leido: false });
    emitir();
    return { consulta: q };
  }
  const consultasPendientes = () => db.consultas.filter(q => q.estado === 'pendiente').sort((a, b) => a.recibida.localeCompare(b.recibida));
  /* Una sola cola ordenada por importancia (prioridad del cliente + urgencia), y a igual importancia por llegada:
     consultas sin responder, pedidos que entraron de noche y mensajes de clientes sin respuesta */
  function colaFueraDeHorario() {
    const items = consultasPendientes().map(q => ({ id: q.id, tipo: 'consulta', fecha: q.recibida, clienteId: q.clienteId, contactoId: q.contactoId, texto: q.texto, imp: importancia(q.clienteId) }));
    db.casos.forEach(c => {
      if (c.fueraDeHorario && c.estado === 'nuevo') items.push({ id: c.id, tipo: 'pedido', casoId: c.id, fecha: c.creado, clienteId: c.clienteId, contactoId: c.contactoId, texto: `${TIPOS[c.tipo].nombre}: ${titulo(c)}`, imp: importancia(c.clienteId, c.prioridad) });
      const m = ultimoDelCliente(c);
      if (m && m.fueraDeHorario && abierto(c)) items.push({ id: m.id, tipo: 'mensaje', casoId: c.id, fecha: m.fecha, clienteId: c.clienteId, contactoId: m.contactoId || c.contactoId, texto: m.texto, imp: importancia(c.clienteId, c.prioridad) });
    });
    return items.sort((a, b) => b.imp.puntos - a.imp.puntos || a.fecha.localeCompare(b.fecha));
  }
  const textoRespuestaConsulta = (q, respuesta) => `Hola ${contacto(q.contactoId).nombre.split(' ')[0]}, te escribimos de Ricser por tu consulta: "${q.texto}"\n${respuesta}`;
  /* o.whatsapp: la respuesta se mandó por WhatsApp y queda registrada en Comunicaciones */
  function atenderConsulta(id, respuesta, actor, o = {}) {
    const q = db.consultas.find(x => x.id === id), t = String(respuesta || '').trim();
    if (!q || q.estado !== 'pendiente') return error('Esa consulta ya fue atendida.');
    if (!t) return error('Anotá qué respondiste.');
    Object.assign(q, { estado: 'atendida', respuesta: t, atendidaPor: actor.nombre, atendidaEl: ahora() });
    if (o.whatsapp) {
      const p = contacto(q.contactoId);
      comunicar({ canal: 'whatsapp', para: 'cliente', destinatario: `${p.nombre} · ${p.telefono}`, contactoId: p.id, cuerpo: textoRespuestaConsulta(q, t), casoId: '', quien: actor.nombre, leido: true });
    }
    log(actor, o.whatsapp ? 'Respondió una consulta por WhatsApp' : 'Atendió una consulta', `"${q.texto}" → ${t}`, { clienteId: q.clienteId });
    emitir();
    return {};
  }

  /* ---------- Datos prolijos: revisión automática (sin Claude, sin costo) ---------- */
  const distancia = (a, b) => {
    let fila = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let diag = fila[0]; fila[0] = i;
      for (let j = 1; j <= b.length; j++) { const t = fila[j]; fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1)); diag = t; }
    }
    return fila[b.length];
  };
  const seParecen = (x, y) => !!x && !!y && (x === y || distancia(x, y) <= 2 || (Math.min(x.length, y.length) >= 6 && (x.includes(y) || y.includes(x))));
  const sugerirPieza = v => { const k = U.clave(v); return PIEZAS.filter(p => seParecen(k, U.clave(p))).sort((a, b) => distancia(k, U.clave(a)) - distancia(k, U.clave(b)))[0] || ''; };
  const nombreLimpio = n => U.clave(U.norm(n).replace(/\b(s\.?\s?a\.?\s?s?|s\.?\s?r\.?\s?l|unipersonal)\b\.?/g, ''));
  const PESO_IMP = { alta: 0, media: 1, baja: 2 };
  /* Se recalcula solo cuando cambian los datos: la lista también se usa en el menú */
  const revision = { version: -1, lista: [] };
  function revisionDatos() {
    if (revision.version === version) return revision.lista;
    const r = [], caso1 = l => l.slice(0, 3).join(', ') + (l.length > 3 ? ` y ${l.length - 3} más` : '');
    const add = (tipo, importancia, titulo, detalle, acciones = []) => r.push({ id: `${tipo}:${titulo}`, tipo, importancia, titulo, detalle, acciones });
    const raras = new Map();
    db.casos.filter(c => c.tipo === 'repuesto' && c.pieza && !PIEZAS.includes(c.pieza)).forEach(c => raras.set(c.pieza, (raras.get(c.pieza) || []).concat(c.numero)));
    raras.forEach((casos, pieza) => { const bien = sugerirPieza(pieza); add('nombre-distinto', 'media', `La pieza "${pieza}" no está en la lista`, `En ${caso1(casos)}. El informe de fallas la cuenta aparte${bien ? ` de "${bien}"` : ''}.`, bien ? [{ accion: 'unificarPieza', texto: `Pasar a "${bien}"`, datos: { pieza, nueva: bien } }] : []); });
    const ficha = (id, texto) => ({ href: `/coordinacion/clientes/${id}`, texto });
    db.contactos.forEach(p => {
      const quien = `${p.nombre} (${cliente(p.clienteId).nombre})`;
      if (U.digitos(p.telefono).length < 8) add('falta-dato', 'alta', `${p.nombre} no tiene teléfono`, `${quien}: no se le puede avisar por WhatsApp.`, [ficha(p.clienteId, 'Abrir la ficha')]);
      if (conAcceso(p) && !/^\S+@\S+\.\w+$/.test(p.mail)) add('falta-dato', 'media', `${p.nombre} no tiene mail`, `${quien} tiene cuenta en el portal pero su ficha no dice el mail.`, [ficha(p.clienteId, 'Abrir la ficha')]);
    });
    const series = new Map();
    db.equipos.forEach(e => {
      const k = U.clave(e.serie), ir = [{ href: `/coordinacion/equipos/${e.id}`, texto: 'Abrir el equipo' }];
      if (k && series.has(k)) add('posible-duplicado', 'alta', `Serie repetida: ${e.serie}`, `${e.modelo} de ${cliente(e.clienteId).nombre} y de ${cliente(equipo(series.get(k)).clienteId).nombre}.`, ir);
      series.set(k, e.id);
      const faltan = [[e.lote, 'el lote'], [e.instalado, 'la fecha de instalación'], [e.garantiaHasta, 'la garantía']].filter(x => !x[0]).map(x => x[1]);
      if (faltan.length) add('falta-dato', faltan.includes('el lote') ? 'media' : 'baja', `A ${e.modelo} le falta ${faltan.join(' y ')}`, `${cliente(e.clienteId).nombre} · serie ${e.serie}.${faltan.includes('el lote') ? ' HanColor lo pide para la garantía.' : ''}`, ir);
    });
    db.clientes.forEach((a, i) => db.clientes.slice(i + 1).forEach(b => {
      const tel = new Set(contactosDe(a.id).map(p => U.digitos(p.telefono).slice(-8)).filter(x => x.length === 8)), comparten = contactosDe(b.id).some(p => tel.has(U.digitos(p.telefono).slice(-8)));
      if (comparten || seParecen(nombreLimpio(a.nombre), nombreLimpio(b.nombre))) add('posible-duplicado', 'alta', `¿${a.nombre} y ${b.nombre} son el mismo?`, `${comparten ? 'Comparten un teléfono' : 'Tienen nombres muy parecidos'}. Si es la misma empresa, sumá la razón social en una sola ficha.`, [ficha(a.id, a.nombre), ficha(b.id, b.nombre)]);
      if (razonesDe(a.id).some(x => razonesDe(b.id).some(y => U.digitos(x.cuit) === U.digitos(y.cuit)))) add('posible-duplicado', 'alta', `${a.nombre} y ${b.nombre} tienen el mismo CUIT`, 'Conviene dejar una sola ficha.', [ficha(a.id, a.nombre), ficha(b.id, b.nombre)]);
    }));
    db.clientes.filter(c => !razonesDe(c.id).length).forEach(c => add('falta-dato', 'media', `${c.nombre} no tiene razón social`, 'No se puede facturar.', [ficha(c.id, 'Abrir la ficha')]));
    enTaller().filter(c => !c.taller.prometido && diasEnTaller(c) >= 1).forEach(c => add('falta-dato', 'baja', `${c.numero} está en el taller sin fecha prometida`, `${equipo(c.equipoId).modelo} de ${cliente(c.clienteId).nombre}, hace ${U.plural(diasEnTaller(c), 'día', 'días')}.`, [{ href: `/coordinacion/casos/${c.numero}`, texto: 'Abrir el caso' }]));
    revision.version = version;
    revision.lista = r.sort((a, b) => PESO_IMP[a.importancia] - PESO_IMP[b.importancia]);
    return revision.lista;
  }
  function unificarPieza(pieza, nueva, actor) {
    if (!PIEZAS.includes(nueva)) return error('Elegí un nombre de la lista de piezas.');
    const lista = db.casos.filter(c => c.tipo === 'repuesto' && c.pieza === pieza);
    if (!lista.length || pieza === nueva) return error('No quedan casos con ese nombre.');
    lista.forEach(c => { c.pieza = nueva; log(actor, 'Unificó el nombre de la pieza', `"${pieza}" → "${nueva}"`, refC(c)); });
    emitir();
    return { casos: lista.length };
  }

  /* ---------- Lo que se le manda a Claude ----------
     Solo datos técnicos, con códigos en lugar de nombres: C01 es un cliente, E01 un equipo. La correspondencia queda en el
     navegador. Nunca van nombres, contactos, direcciones, series, guías, precios ni notas internas. */
  const ACENTOS = { a: '[aáàäâ]', e: '[eéèëê]', i: '[iíìïî]', o: '[oóòöô]', u: '[uúùüû]', n: '[nñ]' };
  const patronDe = v => U.norm(v).split(/[^a-z0-9]+/).filter(Boolean).map(p => [...p].map(x => ACENTOS[x] || x).join('')).join('[^\\p{L}\\d]+');
  const tapar = (t, v, marca) => { const p = patronDe(v); return p ? t.replace(new RegExp(`(?<![\\p{L}\\d])${p}(?![\\p{L}\\d])`, 'giu'), marca) : t; };
  function anonimizar(texto, clienteId) {
    const MARCA = { empresa: '[cliente]', contacto: '[contacto]', direccion: '[lugar]', dinero: '[importe]' };
    let t = String(texto || '').replace(/\S+@\S+\.\w+/g, '[contacto]');
    revisarPrivacidad(t, clienteId).sort((a, b) => b.valor.length - a.valor.length).forEach(h => { t = tapar(t, h.valor, MARCA[h.categoria]); });
    db.usuarios.forEach(u => { t = tapar(t, u.nombre.replace(/\(.*\)/, ''), '[equipo Ricser]'); if (u.rol === 'Técnico' || u.rol === 'Coordinación') t = tapar(t, u.nombre.split(' ')[0], '[equipo Ricser]'); });
    return t.replace(/(US\$|U\$S|\bUSD|\bARS|\$)\s?[\d.,]+/gi, '[importe]').replace(/(?<![\p{L}\d-])\+?\d[\d\s().-]{6,}\d/gu, m => (U.digitos(m).length >= 8 ? '[contacto]' : m));
  }
  const controlClaude = envio => {
    const todo = JSON.stringify(envio), t = plano(todo), h = { empresa: [], contacto: [], direccion: [], dinero: [] };
    const buscar = (k, v) => { const p = plano(v || '').trim(); if (p.length >= 4 && t.includes(` ${p} `) && !h[k].includes(v)) h[k].push(v); };
    db.clientes.forEach(c => { buscar('empresa', c.nombre); buscar('direccion', c.localidad); });
    db.razones.forEach(r => buscar('empresa', r.nombre));
    db.contactos.forEach(p => { buscar('contacto', p.nombre); buscar('contacto', p.mail); const tel = U.digitos(p.telefono).slice(-7); if (tel.length === 7 && (todo.match(/\d[\d\s.-]{5,}\d/g) || []).some(x => U.digitos(x).endsWith(tel))) h.contacto.push(p.telefono); });
    db.equipos.forEach(e => { buscar('direccion', e.direccion); buscar('direccion', e.localidad); if (e.serie && todo.includes(e.serie)) h.contacto.push(e.serie); });
    const plata = todo.match(/US\$|U\$S|\bUSD\b|\bARS\b|\$\s?\d/i);
    if (plata) h.dinero.push(plata[0]);
    const NOMBRES = { empresa: 'Nombres de clientes y razones sociales', contacto: 'Contactos, teléfonos, mails y números de serie', direccion: 'Direcciones y localidades', dinero: 'Precios, costos y presupuestos' };
    return Object.entries(NOMBRES).map(([k, nombre]) => ({ nombre, ok: !h[k].length, valores: h[k] }));
  };
  function paraClaude() {
    const codigos = {}, cod = (pre, lista) => new Map(lista.map((x, i) => { const k = `${pre}${String(i + 1).padStart(2, '0')}`; codigos[k] = x.id; return [x.id, k]; }));
    const cli = cod('C', db.clientes), eq = cod('E', db.equipos), desde = U.iso(new Date(Date.now() - 180 * 864e5));
    const limpio = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null));
    const casos = db.casos.filter(c => abierto(c) || c.creado >= desde).sort((a, b) => a.creado.localeCompare(b.creado)).map(c => {
      const an = t => anonimizar(t, c.clienteId);
      return limpio({ id: c.numero, tipo: TIPOS[c.tipo].corto, estado: estadoInfo(c).texto, creado: c.creado.slice(0, 10), cerrado: (c.cerrado || '').slice(0, 10), urgencia: PRIORIDADES[c.prioridad], cliente: cli.get(c.clienteId), equipo: eq.get(c.equipoId) || 'FALTA',
        pieza: c.pieza, detalle: c.subtipo || (c.estadoEquipo ? ESTADO_EQUIPO[c.estadoEquipo].nombre : ''), descripcion: an(c.descripcion), cobertura: c.cobertura, garantia: c.fabrica ? c.fabrica.resolucion : '', respuestaHanColor: c.fabrica ? an(c.fabrica.respuesta) : '',
        campo: c.observaciones.map(o => an(o.texto)).join(' / '), diagnostico: c.taller ? an(c.taller.diagnostico) : '', repuestosUsados: c.taller ? [...new Set(c.taller.reparaciones.flatMap(r => repuestosDe(c, r).map(x => x.pieza)))].join(', ') : '', resolucion: an(c.resolucion) });
    });
    const equipos = db.equipos.map(e => limpio({ id: eq.get(e.id), cliente: cli.get(e.clienteId), modelo: e.modelo, lote: e.lote || 'FALTA', instalado: e.instalado ? e.instalado.slice(0, 7) : 'FALTA', garantiaHasta: e.garantiaHasta ? e.garantiaHasta.slice(0, 7) : 'FALTA', estado: e.operacion, horasDeUso: e.uso }));
    const envio = { equipos, casos };
    return { envio, codigos, control: controlClaude(envio) };
  }

  /* Marca como leídas novedades internas y mails de la fábrica */
  const leerAvisos = ids => {
    let n = 0;
    db.novedades.concat(db.comunicaciones).forEach(a => { if (ids.includes(a.id) && !a.leido) { a.leido = true; n++; } });
    if (n) emitir();
  };

  /* Rastreo interno por número de caso, de pedido o guía aérea */
  const rastrear = q => {
    const n = U.clave(q).replace(/^awb/, '');
    if (!n) return [];
    const claves = c => [c.numero, c.envio && c.envio.pedido, c.envio && c.envio.guia].filter(Boolean).map(x => U.clave(x).replace(/^awb/, ''));
    const exactos = db.casos.filter(c => claves(c).includes(n));
    return exactos.length ? exactos : n.length < 3 ? [] : db.casos.filter(c => claves(c).some(k => k.includes(n)));
  };

  /* ---------- Para los informes de gestión ---------- */
  /* Primera acción de Coordinación sobre un pedido que entró por el portal o por un técnico (por teléfono se atiende en la llamada) */
  const primeraRespuesta = c => {
    if (['telefono', 'taller'].includes(c.canal)) return null;
    return [...c.hitos.filter(h => h.rol === 'Coordinación').map(h => h.fecha), ...c.mensajes.filter(m => m.rol === 'Coordinación' && m.canal !== 'interno').map(m => m.fecha)].filter(f => f >= c.creado).sort()[0] || null;
  };
  /* En el taller cuenta la primera fecha prometida: correrla no mejora el número */
  const dentroDePlazo = c => !!c.cerrado && completado(c) && (c.taller && c.taller.prometidoInicial ? c.cerrado.slice(0, 10) <= c.taller.prometidoInicial : U.diasEntre(c.creado, c.cerrado) <= plazoDe(c));

  /* Los datos cambiaron por fuera (llegaron del servidor): recalcula y avisa a la pantalla */
  return { db, suscribir, refrescar: emitir, mailFabrica, cliente, contacto, equipo, caso, usuario, razon, contactosDe, razonesDe, equiposDe, casosDe, casosEquipo, cobrosEquipo, cobrosCaso, coordinadores, tecnicos, tecnicosDe, nombreTecnico, conAcceso, auditoria,
    CLASIFICACION, esPrioridad, ultimoContacto, TIPOS, SUBTIPOS, ESTADO_EQUIPO, PRIORIDADES, PIEZAS, PIEZAS_CLIENTE, FRANJAS, PLAZOS, plazoDe, ESTADO_FABRICA, ESTADOS,
    estadoInfo, abierto, completado, flujo, GRUPOS, grupo, motivo, pendienteRespuesta, esperaDesde, porUrgencia, porImportancia, importancia, titulo, garantiaVigente, historialPiezas,
    revisarPrivacidad, vistaFabrica, listaFabrica, verificarVistaFabrica, vistaCliente, recorridoCliente, recorridoInterno, recorridoFabrica, rastreoPublico, razonPrincipal, razonDeCaso,
    textoWhatsApp, registrarWhatsApp, textoGrupoFabrica, avisoGrupo, avisosGrupo, listoParaEnviar, enviarProgramado, recordarPorMail, recordatorios, posponer,
    validarCaso, validarGarantia, turnoPasado, crearCaso, mensaje, adjuntar, compartir, derivar, responderFabrica, despachar, registrarLlegada, asignarVisita, agendarRemoto, avanzar, cambiarPrioridad, llegarASitio, cargarInforme, pedirPieza, cerrar, guardarCostos, registrarCobro,
    hacerPrincipal, facturarCaso, facturarEquipo, agregarRazon, clasificar, asignarCoordinador, actualizarEquipo, agregarCodigo, agregarContacto, crearCliente, agregarEquipo, importar,
    ACCESORIOS, UBICACIONES, RESULTADOS, enTaller, tallerDe, vencidoTaller, diasEnTaller, iniciarTaller, repararTaller, retomarTaller, probarTaller, terminarTaller, cambiarPromesa, ubicarTaller, asignarTaller, notaTaller, EN_BANCO, REASIGNABLE, reasignarTecnico, ETAPAS, cargarFotos, cerrarCasoTecnico, reportarGarantia, cargarReclamo, HANCOLOR, esHanColor, pedirAHanColor, despacharPedido, consultaTec, respuestasDe, abrirConsultaTec, responderConsultaTec, resolverConsultaTec, cierrePendiente, entregarTaller,
    ESTADO_REP, stockDe, reservas, disponible, buscarStock, hayPara, stockBajo, agregarStock, ajustarStock, reponerStock, llegoReposicion, sumarRepuesto, reservarRepuesto, reservarTodo, pedirRepuestoTaller, recibirRepuestoTaller, liberarRepuesto,
    TIPOS_LINEA, VALOR_HORA, subtotal, totalPresupuesto, textoLinea, nombrePresupuesto, conCargoPendiente, empezarPresupuesto, editarPresupuesto, lineaPresupuesto, guardarBorrador, presupuestar, aprobadoAntes, responderPresupuesto, reparadores, repuestosDe, repuestosAbiertos, anotarReparacion,
    revisionDatos, unificarPieza, anonimizar, paraClaude,
    registrarConsulta, consultasPendientes, colaFueraDeHorario, textoRespuestaConsulta, atenderConsulta, leerAvisos, rastrear, primeraRespuesta, dentroDePlazo };
}
