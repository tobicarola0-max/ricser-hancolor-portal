/* Los datos en el navegador. Las consultas se resuelven acá, con las mismas reglas que usa el servidor. Los cambios no:
   cada acción se le pide al servidor, que decide, guarda y devuelve los datos al día. Acá nunca hay datos de otro rol:
   lo que llega ya viene recortado por la base. */
import { U } from './util.js';
import { crearReglas, dbVacia } from './reglas.js';
import { prepararArchivo, subir } from './archivos.js';

const db = dbVacia();
const reglas = crearReglas(db, { sitio: typeof location === 'undefined' ? '' : location.origin });
export const Sesion = {};

const LISTAS = ['usuarios', 'clientes', 'contactos', 'razones', 'equipos', 'casos', 'cobros', 'consultas', 'comunicaciones', 'novedades', 'stock', 'reposiciones', 'consultasTec', 'respuestasTec', 'auditoria'];
let cursor = 0;
/* Presupuestos que se están escribiendo y todavía no se guardaron: lo que llega del servidor no los pisa */
const sinGuardar = new Map();

const mezclar = (viejos, nuevos) => { const m = new Map(viejos.map(x => [x.id, x])); nuevos.forEach(x => m.set(x.id, x)); return [...m.values()]; };
function recibir({ completo, datos, cursor: hasta }) {
  if (completo) { LISTAS.forEach(k => { db[k] = datos[k] || []; }); db.reclamos = datos.reclamos; db.pedidos = datos.pedidos; }
  else LISTAS.forEach(k => { if (datos[k] && datos[k].length) db[k] = mezclar(db[k], datos[k]); });
  sinGuardar.forEach((borrador, id) => { const c = reglas.caso(id); if (c && c.taller) c.taller.borrador = borrador; });
  if (hasta) cursor = hasta;
  reglas.refrescar();
}

/* ---------- Pedidos al servidor ---------- */
const avisos = [];
const avisar = (tipo, dato) => avisos.forEach(f => f(tipo, dato));
async function pedir(ruta, cuerpo) {
  let r;
  try { r = await fetch(ruta, cuerpo ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) } : undefined); } catch {
    return { error: 'No hay conexión. Revisá internet y probá de nuevo: lo que escribiste sigue acá.' };
  }
  if (r.status === 204) return {};
  const j = await r.json().catch(() => null);
  if (r.status === 401) { avisar('sesion'); return { error: 'Tu sesión venció. Volvé a ingresar.' }; }
  if (!r.ok || !j) return { error: (j && j.error) || 'El portal no pudo responder. Probá de nuevo en un momento.', correo: j && j.correo };
  return j;
}

/* Los archivos elegidos se suben primero, directo a Supabase, y la acción lleva solo su número */
const sonArchivos = x => Array.isArray(x) && x.some(a => a && a.archivo instanceof Blob);
async function subirTodos(lista) {
  const total = lista.reduce((n, a) => n + a.archivo.size, 0), van = lista.map(() => 0);
  const avance = () => avisar('subida', { parte: van.reduce((s, x) => s + x, 0) / Math.max(1, total), cuantos: lista.length });
  const salida = [];
  for (const [i, a] of lista.entries()) {
    if (!a.subida) {
      const { archivo: f, error } = await prepararArchivo(a.archivo).catch(() => ({ error: 'No pudimos leer el archivo: elegilo de nuevo.' }));
      if (error) { avisar('subida', null); return { error: `"${a.nombre}": ${error}` }; }
      const p = await pedir('/api/archivos', { nombre: a.nombre, mime: f.type, tamano: f.size });
      if (p.error) { avisar('subida', null); return { error: `${a.nombre}: ${p.error}` }; }
      const falla = await subir(p.url, f, x => { van[i] = x * a.archivo.size; avance(); });
      if (falla) { avisar('subida', null); return { error: `No se pudo subir "${a.nombre}". ${falla}` }; }
      a.subida = p.subida; // si algo falla después, no se vuelve a subir
    }
    van[i] = a.archivo.size; avance();
    salida.push({ subida: a.subida });
  }
  avisar('subida', null);
  return { salida };
}
async function conArchivos(args) {
  const listos = [];
  for (const a of args) {
    const lista = sonArchivos(a) ? a : a && typeof a === 'object' && sonArchivos(a.archivos) ? a.archivos : null;
    if (!lista) { listos.push(a); continue; }
    const r = await subirTodos(lista);
    if (r.error) return r;
    listos.push(lista === a ? r.salida : Object.assign({}, a, { archivos: r.salida }));
  }
  return { listos };
}

const accion = nombre => async (...args) => {
  const a = await conArchivos(args);
  if (a.error) return a;
  const j = await pedir('/api/accion', { accion: nombre, args: a.listos, cursor });
  if (j.correo) avisar('correo', j.correo);
  if (j.error) return { error: j.error };
  recibir(j);
  return j.resultado || {};
};
/* Las mismas que autoriza servidor/permisos.ts */
const ACCIONES = ['crearCaso', 'mensaje', 'adjuntar', 'compartir', 'derivar', 'responderFabrica', 'despachar', 'registrarLlegada', 'asignarVisita', 'agendarRemoto', 'avanzar',
  'cambiarPrioridad', 'llegarASitio', 'cargarInforme', 'cerrar', 'guardarCostos', 'registrarCobro', 'posponer', 'registrarWhatsApp', 'avisoGrupo', 'enviarProgramado',
  'recordarPorMail', 'leerAvisos', 'registrarConsulta', 'atenderConsulta', 'reintentarMail', 'hacerPrincipal', 'facturarCaso', 'facturarEquipo', 'agregarRazon',
  'clasificar', 'asignarCoordinador', 'actualizarEquipo', 'agregarCodigo', 'agregarContacto', 'crearCliente', 'agregarEquipo', 'importar', 'unificarPieza',
  'iniciarTaller', 'repararTaller', 'retomarTaller', 'probarTaller', 'terminarTaller', 'cambiarPromesa', 'ubicarTaller', 'asignarTaller', 'notaTaller', 'entregarTaller',
  'sumarRepuesto', 'reservarRepuesto', 'reservarTodo', 'pedirRepuestoTaller', 'recibirRepuestoTaller', 'liberarRepuesto', 'responderPresupuesto', 'anotarReparacion',
  'agregarStock', 'ajustarStock', 'reponerStock', 'llegoReposicion', 'cargarFotos', 'cerrarCasoTecnico', 'reportarGarantia', 'reasignarTecnico', 'cargarReclamo',
  'abrirConsultaTec', 'responderConsultaTec', 'resolverConsultaTec', 'pedirAHanColor', 'despacharPedido'];
const remotas = Object.fromEntries(ACCIONES.map(n => [n, accion(n)]));

/* Lo que falta completar se avisa antes de subir las fotos: con mala señal no hay que esperar la subida para enterarse. El servidor lo vuelve a revisar */
const revisadas = {
  crearCaso: async (d, ...resto) => { const falta = reglas.validarCaso(d); return falta ? { error: falta } : remotas.crearCaso(d, ...resto); },
  reportarGarantia: async (id, d, ...resto) => { const falta = reglas.validarGarantia(id, d); return falta ? { error: falta } : remotas.reportarGarantia(id, d, ...resto); },
};

/* ---------- Presupuesto: se escribe acá y se guarda solo cada tanto ---------- */
const relojes = new Map();
function guardarPronto(id) {
  const c = reglas.caso(id);
  if (!c || !c.taller) return;
  sinGuardar.set(id, c.taller.borrador);
  clearTimeout(relojes.get(id));
  relojes.set(id, setTimeout(async () => {
    const b = sinGuardar.get(id), foto = JSON.stringify(b);
    const r = await accion('guardarBorrador')(id, b);
    if (!r.error && JSON.stringify(sinGuardar.get(id)) === foto) sinGuardar.delete(id);
  }, 1500));
}
const locales = {
  empezarPresupuesto: (id, actor) => { const r = reglas.empezarPresupuesto(id, actor); if (!r.error) guardarPronto(id); return r; },
  editarPresupuesto: (id, ...resto) => { const t = reglas.editarPresupuesto(id, ...resto); guardarPronto(id); return t; },
  lineaPresupuesto: (id, ...resto) => { const r = reglas.lineaPresupuesto(id, ...resto); if (!r.error) guardarPronto(id); return r; },
  presupuestar: async (id, d) => {
    clearTimeout(relojes.get(id));
    const borrador = reglas.caso(id).taller.borrador, r = await accion('presupuestar')(id, Object.assign({}, d, { borrador }));
    if (!r.error) { sinGuardar.delete(id); const c = reglas.caso(id); c.taller.borrador = null; reglas.refrescar(); }
    return r;
  },
};

/* ---------- Al día ---------- */
async function sincronizar() {
  const j = await pedir(`/api/datos?desde=${cursor}`);
  if (j.datos) recibir(j);
}
/* Al entrar viaja lo reciente: el historial largo de una ficha se trae al abrirla */
const traidos = new Set();
async function traerHistorial(que, id) {
  const k = `${que}:${id}`;
  if (!id || traidos.has(k)) return;
  traidos.add(k);
  const j = await pedir(`/api/datos?${que}=${encodeURIComponent(id)}`);
  if (j.error) { traidos.delete(k); return; }
  recibir(j);
}
/* Informes del Administrador: los calcula la base. Se vuelven a pedir si cambió algo */
const informes = new Map();
function informe(mes) {
  const x = informes.get(mes);
  if (!x || x.cursor !== cursor) {
    const nuevo = { cursor, datos: x ? x.datos : null, error: '' };
    informes.set(mes, nuevo);
    pedir(`/api/informes?mes=${mes}`).then(j => { if (j.error) nuevo.error = j.error; else nuevo.datos = j; reglas.refrescar(); });
  }
  return informes.get(mes);
}
async function cuentas(hacer, id, datos) {
  const j = await pedir('/api/usuarios', { hacer, id, datos, cursor });
  if (j.error) return { error: j.error };
  recibir(j);
  return j.resultado;
}

export const Store = Object.assign({}, reglas, remotas, revisadas, locales, { recibir, sincronizar, traerHistorial, informe, cuentas, pedir, alAvisar: f => avisos.push(f), hayBorradores: () => sinGuardar.size > 0 });
export { U };
