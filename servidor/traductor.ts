/* Traduce entre las filas de la base (nombres en inglés, instantes con zona) y los objetos que usan las reglas y las
   pantallas (nombres en castellano, hora argentina). Y compara antes y después de una regla para saber qué guardar.
   No depende de Next: también lo usa la carga de datos de prueba. */
import { U } from '../portal/util.js';
import { Catalogo } from '../portal/catalogo.js';
import { crearReglas, dbVacia } from '../portal/reglas.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Fila = Record<string, any>;
export type Db = Record<string, any>;
type Conversion = [deBase: (v: any) => any, aBase: (v: any) => any];
type Mapa = Record<string, [columna: string, tipo: Conversion, soloLectura?: 'lee']>;

const txt: Conversion = [v => v ?? '', v => v ?? ''];
const id: Conversion = [v => v ?? '', v => v || null];
const num: Conversion = [v => Number(v ?? 0), v => Number(v) || 0];
const si: Conversion = [v => !!v, v => !!v];
const tal: Conversion = [v => v ?? null, v => v ?? null];
const lista: Conversion = [v => v ?? [], v => v ?? []];
const dia: Conversion = [v => v ?? '', v => v || null];
const instante: Conversion = [v => (v ? U.iso(new Date(v)) : ''), v => (v ? U.aFecha(v).toISOString() : null)];

export const ROLES: Record<string, string> = { coordinacion: 'Coordinación', tecnico: 'Técnico', fabrica: 'Fábrica', cliente: 'Cliente', admin_general: 'Administrador' };
const INSTALACION = { estadoLugar: 'Sin relevar', electrico: 'Sin relevar', espacio: 'Sin relevar', observaciones: '' };
const rol: Conversion = [v => ROLES[v] ?? '', v => Object.keys(ROLES).find(k => ROLES[k] === v)];
const pre: Conversion = [v => ({ ...INSTALACION, ...(v ?? {}) }), v => v];

/* Objeto del portal → [columna, conversión]. 'lee': la pone la base y nunca se manda */
const MAPAS: Record<string, { tabla: string; campos: Mapa }> = {
  usuarios: { tabla: 'profiles', campos: { id: ['id', id], nombre: ['full_name', txt, 'lee'], rol: ['role', rol, 'lee'], puesto: ['position', txt, 'lee'], zona: ['zone', txt, 'lee'], telefono: ['phone', txt, 'lee'], mail: ['email', txt, 'lee'],
    coordinadorId: ['coordinator_id', id, 'lee'], activo: ['active', si, 'lee'], empresaId: ['client_id', id, 'lee'] } },
  clientes: { tabla: 'clients', campos: { id: ['id', id], nombre: ['name', txt], localidad: ['locality', txt], desde: ['customer_since', dia], clasificacion: ['crm_class', txt], coordinadorId: ['coordinator_id', id], nota: ['note', txt], ultimo: ['last_contact_at', instante, 'lee'] } },
  contactos: { tabla: 'client_contacts', campos: { id: ['id', id], clienteId: ['client_id', id], nombre: ['full_name', txt], puesto: ['position', txt], telefono: ['phone', txt], mail: ['email', txt], cuentaId: ['profile_id', id, 'lee'] } },
  razones: { tabla: 'client_billing_entities', campos: { id: ['id', id], clienteId: ['client_id', id], nombre: ['legal_name', txt], cuit: ['cuit', txt], iva: ['tax_condition', txt], domicilio: ['address', txt], principal: ['is_primary', si] } },
  equipos: { tabla: 'equipments', campos: { id: ['id', id], clienteId: ['client_id', id], razonId: ['billing_entity_id', id], contactoId: ['contact_id', id], modelo: ['model', txt], foto: ['photo_key', txt], serie: ['serial', txt], lote: ['batch', txt], direccion: ['address', txt],
    localidad: ['locality', txt], instalado: ['installed_on', dia], garantiaHasta: ['warranty_until', dia], uso: ['usage_hours', num], cabezal: ['head_installed_on', dia], operacion: ['operational_status', txt], pre: ['installation_data', pre], codigos: ['activation_codes', lista] } },
  cobros: { tabla: 'equipment_charges', campos: { id: ['id', id], equipoId: ['equipment_id', id], casoId: ['case_number', id], razonId: ['billing_entity_id', id], concepto: ['concept', txt], monto: ['amount', num], estado: ['status', txt], comprobante: ['receipt', txt], fecha: ['created_at', instante, 'lee'] } },
  comunicaciones: { tabla: 'communications', campos: { id: ['id', id], canal: ['channel', txt], para: ['audience', txt], destinatario: ['recipient', txt], contactoId: ['contact_id', id], asunto: ['subject', txt], cuerpo: ['body', txt], casoId: ['case_number', id], quien: ['author_name', txt],
    leido: ['is_read', si], estado: ['status', txt], enviarDesde: ['send_from', instante], enviado: ['sent_at', instante], error: ['error', txt, 'lee'], fecha: ['created_at', instante, 'lee'] } },
  novedades: { tabla: 'notifications', campos: { id: ['id', id], casoId: ['case_number', id], clienteId: ['client_id', id], coordinadorId: ['coordinator_id', id], texto: ['body', txt], leido: ['is_read', si], fecha: ['created_at', instante, 'lee'] } },
  consultas: { tabla: 'after_hours_inquiries', campos: { id: ['id', id], clienteId: ['client_id', id], contactoId: ['contact_id', id], texto: ['body', txt], estado: ['status', txt], respuesta: ['answer', txt], atendidaPor: ['answered_by', txt], atendidaEl: ['answered_at', instante], recibida: ['created_at', instante, 'lee'] } },
  stock: { tabla: 'stock_items', campos: { id: ['id', id], pieza: ['part', txt], modelos: ['models', lista], cantidad: ['quantity', num], minimo: ['min_quantity', num], ubicacion: ['location', txt], precio: ['price', num] } },
  reposiciones: { tabla: 'stock_orders', campos: { id: ['id', id], stockId: ['stock_item_id', id], cantidad: ['quantity', num], proveedor: ['supplier', txt], eta: ['eta', dia], estado: ['status', txt], quien: ['ordered_by', txt], recibido: ['received_at', instante], pedido: ['created_at', instante, 'lee'],
    casoId: ['case_number', id], lineaId: ['line_id', txt], guia: ['waybill', txt], transportista: ['carrier', txt], despachado: ['dispatched_at', instante] } },
  /* Consultas entre técnicos: la firma la pone la base */
  consultasTec: { tabla: 'tech_questions', campos: { id: ['id', id], casoId: ['case_number', id], modelo: ['equipment_model', txt], pieza: ['piece', txt], texto: ['body', txt], resuelta: ['solved', si],
    quien: ['author_name', txt, 'lee'], quienId: ['author_id', id, 'lee'], fecha: ['created_at', instante, 'lee'] } },
  respuestasTec: { tabla: 'tech_answers', campos: { id: ['id', id], consultaId: ['question_id', id], texto: ['body', txt], quien: ['author_name', txt, 'lee'], quienId: ['author_id', id, 'lee'], fecha: ['created_at', instante, 'lee'] } },
  auditoria: { tabla: 'audit_logs', campos: { id: ['id', txt], fecha: ['occurred_at', instante, 'lee'], quien: ['user_name', txt, 'lee'], rol: ['user_role', txt, 'lee'], accion: ['action', txt, 'lee'], detalle: ['detail', txt, 'lee'], casoId: ['case_number', tal, 'lee'], clienteId: ['client_id', tal, 'lee'], equipoId: ['equipment_id', tal, 'lee'] } },
};
const CASO: Mapa = { numero: ['number', txt], tipo: ['type', txt], estado: ['status', txt], prioridad: ['urgency', txt], canal: ['channel', txt], fueraDeHorario: ['off_hours', si], clienteId: ['client_id', id], contactoId: ['contact_id', id], equipoId: ['equipment_id', id],
  razonId: ['billing_entity_id', id], coordinadorId: ['coordinator_id', id], tecnicoId: ['technician_id', id], origenId: ['origin_case', id], subtipo: ['subtype', txt], estadoEquipo: ['equipment_state', txt], pieza: ['piece', txt], descripcion: ['description', txt], items: ['items', lista],
  contactoHorario: ['contact_schedule', tal], cobertura: ['coverage', txt], turno: ['scheduled_at', instante], avisoCliente: ['client_notice', tal], posponerHasta: ['reminder_at', instante], ultimoRecordatorio: ['last_reminder_at', instante], primeraVez: ['first_time_fix', tal], resolucion: ['resolution', txt],
  cerrado: ['closed_at', instante], creado: ['created_at', instante, 'lee'], creadoPor: ['created_by_name', txt, 'lee'], actividad: ['last_activity_at', instante, 'lee'] };
const FABRICA: Mapa = { derivado: ['factory_referred_at', instante], descripcion: ['factory_description', txt], resolucion: ['factory_resolution', tal], respuesta: ['factory_response', txt], respondido: ['factory_responded_at', instante], reclamo: ['factory_claim', txt] };
const ENVIO: Mapa = { pedido: ['order_number', txt], guia: ['waybill', txt], transportista: ['carrier', txt], origen: ['shipping_origin', txt], despachado: ['dispatched_at', instante], eta: ['eta', dia], recibido: ['received_at', instante] };
const COSTOS: Mapa = { costo: ['cost', num], precio: ['price', num] };

const leer = (m: Mapa, f: Fila): Fila => Object.fromEntries(Object.entries(m).map(([k, [col, [de]]]) => [k, de(f[col])]));
const escribir = (m: Mapa, o: Fila): Fila => Object.fromEntries(Object.entries(m).filter(([, x]) => x[2] !== 'lee').map(([k, [col, [, a]]]) => [col, a(o[k])]));

/* ---------- De la base al portal ---------- */
function leerTaller(f: Fila): Fila | null {
  const w = f.workshop;
  if (!w) return null;
  const t: Fila = { ingreso: '', trajo: '', recibio: '', accesorios: [], otros: '', estadoFisico: '', ubicacion: '', prometido: '', prometidoInicial: '', diagnostico: '', trabajo: '', presupuestos: [], repuestos: [], reparaciones: [], sinCargo: false, sinReparar: false, retiro: null, ...Object.fromEntries(Object.entries(w).filter(([, v]) => v != null)) };
  /* El presupuesto vigente es uno de la lista, no una copia: las reglas cambian su respuesta en un solo lugar */
  t.presupuesto = t.presupuestos.find((p: Fila) => p.version === w.vigente) ?? null;
  t.borrador = f.workshop_draft ?? null;
  delete t.vigente;
  return t;
}
const escribirTaller = (t: Fila | null | undefined) => {
  if (!t) return null;
  const { presupuesto, borrador, ...resto } = t;
  void borrador;
  return { ...resto, vigente: presupuesto ? presupuesto.version : null };
};
export const leerAdjunto = (a: Fila): Fila => ({ id: a.id, nombre: a.name, tipo: a.kind, tamano: Number(a.size_bytes ?? 0), quien: a.author_name ?? '', rol: a.author_role ?? '', fecha: instante[0](a.created_at), cliente: !!a.visible_to_client, fabrica: !!a.visible_to_factory, etapa: a.stage ?? '', url: `/api/archivos/${a.id}` });
const leerMensaje = (m: Fila): Fila => ({ id: m.id, canal: m.channel, autor: m.author_name, rol: m.author_role, fecha: instante[0](m.created_at), texto: m.body, ...(m.via === 'whatsapp' ? { via: 'whatsapp' } : {}), ...(m.contact_id ? { contactoId: m.contact_id } : {}), ...(m.off_hours ? { fueraDeHorario: true } : {}) });

export function leerCaso(f: Fila, hijos: { eventos?: Fila[]; mensajes?: Fila[]; adjuntos?: Fila[]; observaciones?: Fila[] } = {}): Fila {
  const envio: Fila | null = f.shipping_origin ? leer(ENVIO, f) : null;
  if (envio && f.shipping_stage) envio.etapa = f.shipping_stage;
  return { id: f.number, ...leer(CASO, f), fabrica: f.factory_referred_at ? leer(FABRICA, f) : null, envio, costos: leer(COSTOS, f), taller: leerTaller(f),
    hitos: (hijos.eventos ?? []).map(e => ({ estado: e.status, fecha: instante[0](e.occurred_at), quien: e.actor_name ?? '', rol: e.actor_role ?? '' })),
    mensajes: (hijos.mensajes ?? []).map(leerMensaje), adjuntos: (hijos.adjuntos ?? []).map(leerAdjunto),
    observaciones: (hijos.observaciones ?? []).map(o => ({ fecha: instante[0](o.created_at), quien: o.author_name, texto: o.body })) };
}

const agrupar = (filas: Fila[] = []) => { const m = new Map<string, Fila[]>(); filas.forEach(f => { const l = m.get(f.case_number); if (l) l.push(f); else m.set(f.case_number, [f]); }); return m; };
const DE_FILAS = Object.fromEntries(Object.entries(MAPAS).map(([k, v]) => [k, v.tabla]));

/* Solo arma las listas que vinieron: sirve para la carga completa y para los cambios de a poco */
export function leerFilas(f: Fila): Db {
  const db: Db = {};
  Object.entries(DE_FILAS).forEach(([k, tabla]) => { if (f[tabla]) db[k] = f[tabla].map((x: Fila) => leer(MAPAS[k].campos, x)); });
  if (f.cases) {
    const ev = agrupar(f.case_events), me = agrupar(f.case_messages), ad = agrupar(f.case_attachments), ob = agrupar(f.case_observations);
    db.casos = f.cases.map((c: Fila) => leerCaso(c, { eventos: ev.get(c.number), mensajes: me.get(c.number), adjuntos: ad.get(c.number), observaciones: ob.get(c.number) }));
  }
  if (f.counters) db.contadores = { caso: 0, pedido: 0, presupuesto: 0, ...f.counters };
  return db;
}
export const armarDb = (f: Fila): Db => ({ ...dbVacia(), ...leerFilas(f) });

/* HanColor: de las vistas factory_* a lo que muestra su portal. Acá no hay ningún caso ni ningún cliente */
const ESTADO_FABRICA = crearReglas(dbVacia()).ESTADO_FABRICA as unknown as Record<string, [string, string]>;
export function armarFabrica(f: Fila): Db {
  const ad = agrupar(f.factory_attachments), me = agrupar(f.factory_messages);
  const reclamos = (f.factory_cases ?? []).map((c: Fila) => {
    const [estadoTexto, tono] = ESTADO_FABRICA[c.status] ?? ESTADO_FABRICA.cerrado;
    return { numero: c.case_number, estado: c.status, estadoTexto, tono, derivado: instante[0](c.referred_at), modelo: c.model, foto: (Catalogo.de({ foto: c.photo_key, modelo: c.model }) || ({} as Fila)).id || '', serie: c.serial, lote: c.batch, pieza: c.piece,
      descripcion: c.technical_description, resolucion: c.resolution, respuesta: c.response, respondido: instante[0](c.responded_at),
      envio: c.waybill ? { guia: c.waybill, transportista: c.carrier, despachado: instante[0](c.dispatched_at), eta: c.eta ?? '', recibido: instante[0](c.received_at) } : null,
      adjuntos: (ad.get(c.case_number) ?? []).map(a => ({ id: a.id, tipo: a.kind, tamano: Number(a.size_bytes ?? 0), fecha: instante[0](a.created_at), nombre: a.name, url: `/api/archivos/${a.id}` })),
      mensajes: (me.get(c.case_number) ?? []).map(m => ({ id: m.id, fecha: instante[0](m.created_at), texto: m.body, autor: m.author, rol: m.author === 'HanColor' ? 'Fábrica' : 'Coordinación' })) };
  });
  const comunicaciones = (f.factory_mails ?? []).map((w: Fila) => ({ id: w.id, canal: 'mail', para: 'fabrica', asunto: w.subject, cuerpo: w.body, casoId: w.case_number, fecha: instante[0](w.created_at), leido: !!w.is_read, quien: 'Ricser', estado: 'enviado' }));
  /* Pedidos de repuestos a HanColor: pieza, modelos y cantidad. Ni precios ni el caso que lo originó */
  const pedidos = (f.factory_orders ?? []).map((o: Fila) => ({ id: o.id, pieza: o.part, modelos: o.models ?? [], cantidad: Number(o.quantity ?? 0), estado: o.status, eta: o.eta ?? '', guia: o.waybill ?? '', transportista: o.carrier ?? '',
    despachado: instante[0](o.dispatched_at), recibido: instante[0](o.received_at), pedido: instante[0](o.created_at) }));
  return { ...dbVacia(), reclamos, comunicaciones, pedidos };
}

/* ---------- Del portal a la base ---------- */
export function escribirCaso(c: Fila): Fila {
  return { ...escribir(CASO, c), ...escribir(FABRICA, c.fabrica ?? {}), ...escribir(ENVIO, c.envio ?? {}), ...escribir(COSTOS, c.costos ?? {}), workshop: escribirTaller(c.taller), workshop_draft: c.taller ? c.taller.borrador ?? null : null };
}
const escribirHijos = (c: Fila) => ({
  case_events: (c.hitos ?? []).map((h: Fila) => ({ case_number: c.id, status: h.estado, actor_name: h.quien, actor_role: h.rol, occurred_at: instante[1](h.fecha) })),
  case_messages: (c.mensajes ?? []).map((m: Fila) => ({ id: m.id, case_number: c.id, channel: m.canal, via: m.via ?? 'portal', author_name: m.autor, author_role: m.rol, contact_id: m.contactoId || null, off_hours: !!m.fueraDeHorario, body: m.texto, created_at: instante[1](m.fecha) })),
  case_observations: (c.observaciones ?? []).map((o: Fila) => ({ case_number: c.id, author_name: o.quien, body: o.texto, created_at: instante[1](o.fecha) })),
  case_attachments: (c.adjuntos ?? []).map((a: Fila) => ({ id: a.id, case_number: c.id, name: a.nombre, kind: a.tipo, mime_type: a.mime ?? '', size_bytes: a.tamano ?? 0, storage_path: a.ruta ?? '', author_name: a.quien, author_role: a.rol, visible_to_client: !!a.cliente, visible_to_factory: !!a.fabrica, stage: a.etapa || null, created_at: instante[1](a.fecha) })),
});

/* Orden de alta: primero lo que otros necesitan para existir */
const ORDEN = ['clients', 'client_contacts', 'client_billing_entities', 'equipments', 'cases', 'case_events', 'case_messages', 'case_observations', 'case_attachments', 'equipment_charges', 'communications', 'notifications', 'after_hours_inquiries', 'stock_items', 'stock_orders', 'tech_questions', 'tech_answers'];
const SE_GUARDAN = ['clientes', 'contactos', 'razones', 'equipos', 'cobros', 'comunicaciones', 'novedades', 'consultas', 'stock', 'reposiciones', 'consultasTec', 'respuestasTec'];

type Foto = { filas: Map<string, Fila>; contadores: Fila };
const igual = (a: any, b: any) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/* Cómo estaba todo antes de correr la regla */
export function sacarFoto(db: Db): Foto {
  const filas = new Map<string, Fila>();
  SE_GUARDAN.forEach(k => db[k].forEach((o: Fila) => filas.set(`${MAPAS[k].tabla}:${o.id}`, structuredClone(escribir(MAPAS[k].campos, o)))));
  db.casos.forEach((c: Fila) => {
    filas.set(`cases:${c.id}`, structuredClone(escribirCaso(c)));
    const h = escribirHijos(c);
    filas.set(`eventos:${c.id}`, { n: h.case_events.length }); filas.set(`observaciones:${c.id}`, { n: h.case_observations.length });
    h.case_messages.forEach((m: Fila) => filas.set(`case_messages:${m.id}`, m)); h.case_attachments.forEach((a: Fila) => filas.set(`case_attachments:${a.id}`, a));
  });
  return { filas, contadores: { ...db.contadores } };
}

export type Cambios = { contadores: Fila[]; insertar: { tabla: string; fila: Fila }[]; actualizar: { tabla: string; id: string; version: number; fila: Fila }[]; acciones: Fila[] };
/* versiones: "tabla:id" → versión leída. Si cambió en el medio, la base rechaza y se reintenta */
export function compararConFoto(db: Db, foto: Foto, versiones: Map<string, number>): Cambios {
  const insertar: Cambios['insertar'] = [], actualizar: Cambios['actualizar'] = [];
  const revisar = (tabla: string, clave: string, fila: Fila, soloColumnas?: string[]) => {
    const antes = foto.filas.get(`${tabla}:${clave}`);
    if (!antes) { insertar.push({ tabla, fila }); return; }
    const distintas = Object.keys(fila).filter(k => (!soloColumnas || soloColumnas.includes(k)) && !igual(antes[k], fila[k]));
    if (distintas.length) actualizar.push({ tabla, id: clave, version: versiones.get(`${tabla}:${clave}`) ?? 1, fila: Object.fromEntries(distintas.map(k => [k, fila[k]])) });
  };
  SE_GUARDAN.forEach(k => db[k].forEach((o: Fila) => revisar(MAPAS[k].tabla, o.id, escribir(MAPAS[k].campos, o))));
  db.casos.forEach((c: Fila) => {
    revisar('cases', c.id, escribirCaso(c));
    const h = escribirHijos(c);
    h.case_events.slice(foto.filas.get(`eventos:${c.id}`)?.n ?? 0).forEach((fila: Fila) => insertar.push({ tabla: 'case_events', fila }));
    h.case_observations.slice(foto.filas.get(`observaciones:${c.id}`)?.n ?? 0).forEach((fila: Fila) => insertar.push({ tabla: 'case_observations', fila }));
    h.case_messages.forEach((m: Fila) => { if (!foto.filas.has(`case_messages:${m.id}`)) insertar.push({ tabla: 'case_messages', fila: m }); });
    h.case_attachments.forEach((a: Fila) => revisar('case_attachments', a.id, a, ['visible_to_client', 'visible_to_factory']));
  });
  insertar.sort((a, b) => ORDEN.indexOf(a.tabla) - ORDEN.indexOf(b.tabla));
  const year = Number(U.mesActual().slice(0, 4));
  const contadores = Object.keys(db.contadores).filter(k => db.contadores[k] !== foto.contadores[k]).map(kind => ({ kind, year, antes: foto.contadores[kind], despues: db.contadores[kind] }));
  const acciones = db.auditoria.map((a: Fila) => ({ accion: a.accion, detalle: a.detalle, caso: a.casoId, cliente: a.clienteId, equipo: a.equipoId }));
  return { contadores, insertar, actualizar, acciones };
}
export function leerVersiones(f: Fila): Map<string, number> {
  const m = new Map<string, number>();
  Object.entries(f).forEach(([tabla, filas]) => { if (Array.isArray(filas)) filas.forEach((x: Fila) => { if (x && x.version) m.set(`${tabla}:${x.number && tabla === 'cases' ? x.number : x.id}`, x.version); }); });
  return m;
}

/* Filas completas, con sus fechas, para cargar historia (solo la usa el seed, con la clave del servidor) */
export function filasParaCargar(db: Db): Record<string, Fila[]> {
  const r: Record<string, Fila[]> = {};
  const conFecha = (o: Fila, campo: string) => (o[campo] ? { created_at: instante[1](o[campo]) } : {});
  const FECHA: Record<string, string> = { cobros: 'fecha', comunicaciones: 'fecha', novedades: 'fecha', consultas: 'recibida', reposiciones: 'pedido' };
  SE_GUARDAN.forEach(k => { r[MAPAS[k].tabla] = db[k].map((o: Fila) => ({ ...escribir(MAPAS[k].campos, o), ...(FECHA[k] ? conFecha(o, FECHA[k]) : {}) })); });
  r.cases = db.casos.map((c: Fila) => ({ ...escribirCaso(c), created_at: instante[1](c.creado), last_activity_at: instante[1](c.actividad || c.cerrado || c.creado), created_by_name: c.creadoPor ?? '' }));
  ['case_events', 'case_messages', 'case_observations', 'case_attachments'].forEach(t => { r[t] = db.casos.flatMap((c: Fila) => (escribirHijos(c) as Record<string, Fila[]>)[t]); });
  r.audit_logs = db.auditoria.map((a: Fila) => ({ source: 'accion', occurred_at: instante[1](a.fecha), user_id: a.quienId || null, user_name: a.quien, user_role: a.rol, action: a.accion, detail: a.detalle ?? '', case_number: a.casoId || null, client_id: a.clienteId || null, equipment_id: a.equipoId || null }));
  return r;
}
export const ORDEN_DE_CARGA = [...ORDEN, 'audit_logs'];
