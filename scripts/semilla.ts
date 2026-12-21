/* Cuentas y datos de ejemplo.
   · EQUIPO es lo único que se carga en el portal real: las personas de Ricser con su nombre real (solo el de pila) y un mail de
     prueba, y HanColor con un nombre de prueba. El mail real, el WhatsApp y la zona los completa el Administrador General.
   · CLIENTES_DE_EJEMPLO y armarHistoria son solo para las pruebas automáticas, y todo es ficticio: empresas, personas, CUIT,
     teléfonos, equipos, depósito, importes y guías. En una base real no se podrían borrar: nunca se cargan ahí.
   La historia se arma corriendo las mismas reglas del portal con un reloj simulado: cada caso pasa por sus etapas, con sus
   fechas, como si hubiera ocurrido. Hay casos cerrados del mes anterior y del actual, y abiertos en todos los estados. */
import { U } from '../portal/util.js';
import { crearReglas, dbVacia } from '../portal/reglas.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Obj = Record<string, any>;
export type Cuenta = { clave: string; rol: 'admin_general' | 'coordinacion' | 'tecnico' | 'fabrica' | 'cliente'; nombre: string; usuario: string; puesto?: string; telefono?: string; zona?: string; coordinador?: string };
export const EQUIPO: Cuenta[] = [
  { clave: 'alan', rol: 'admin_general', nombre: 'Alan', usuario: 'alan', puesto: 'Gerente' },
  { clave: 'edgar', rol: 'admin_general', nombre: 'Edgar', usuario: 'edgar', puesto: 'Jefe' },
  { clave: 'carolina', rol: 'admin_general', nombre: 'Carolina', usuario: 'carolina', puesto: 'Administrador' },
  { clave: 'matias', rol: 'coordinacion', nombre: 'Matías', usuario: 'matias', puesto: 'Coordinador' },
  { clave: 'rocio', rol: 'coordinacion', nombre: 'Rocío', usuario: 'rocio', puesto: 'Coordinadora' },
  /* Puestos y de quién depende cada técnico: como los cargó el usuario el 2026-12-18. Se cambian en Administrador General → Usuarios */
  { clave: 'cristian', rol: 'tecnico', nombre: 'Cristian', usuario: 'cristian', coordinador: 'matias' },
  { clave: 'hugo', rol: 'tecnico', nombre: 'Hugo', usuario: 'hugo', coordinador: 'matias' },
  { clave: 'jonathan', rol: 'tecnico', nombre: 'Jonathan', usuario: 'jonathan', coordinador: 'matias' },
  { clave: 'leonardo', rol: 'tecnico', nombre: 'Leonardo', usuario: 'leonardo', coordinador: 'rocio' },
  { clave: 'ian', rol: 'tecnico', nombre: 'Ian', usuario: 'ian', coordinador: 'rocio' },
  { clave: 'marcos', rol: 'tecnico', nombre: 'Marcos', usuario: 'marcos', coordinador: 'matias' },
  { clave: 'mariano', rol: 'tecnico', nombre: 'Mariano', usuario: 'mariano', coordinador: 'matias' },
  { clave: 'liwei', rol: 'fabrica', nombre: 'Li Wei', usuario: 'hancolor', puesto: 'Garantías HanColor' },
];
export const CLIENTES_DE_EJEMPLO: Cuenta[] = [
  { clave: 'paula', rol: 'cliente', nombre: 'Paula Medina', usuario: 'paula', puesto: 'Compras', telefono: '223 555-0100' },
  { clave: 'javier', rol: 'cliente', nombre: 'Javier Ortiz', usuario: 'javier', puesto: 'Jefe de producción', telefono: '223 555-0118' },
  { clave: 'nicolas', rol: 'cliente', nombre: 'Nicolás Ferreyra', usuario: 'nicolas', puesto: 'Dueño', telefono: '341 555-0177' },
];
export const CUENTAS: Cuenta[] = [...EQUIPO, ...CLIENTES_DE_EJEMPLO];
export type Ids = Record<string, string>;
export type Foto = { nombre: string; tipo: 'foto'; mime: string; tamano: number; ruta: string };

export function armarHistoria(id: Ids, correo: (usuario: string) => string, fotos: Foto[]) {
  const db = dbVacia() as Obj;
  let reloj = U.iso(new Date());
  const S = crearReglas(db as any, { ahora: () => reloj }) as any;
  const ahora = U.iso(new Date()), HOY = ahora.slice(0, 10);
  const sumarDias = (f: string, n: number) => U.iso(new Date(U.aFecha(f).getTime() + n * 864e5)).slice(0, 10);
  const habil = (f: string) => { const d = new Date(`${f}T12:00:00Z`).getUTCDay(); return d > 0 && d < 6; };
  /* n días hábiles desde hoy, a la hora indicada */
  const H = (n: number, hora = '12:00') => { let f = HOY; for (let k = Math.abs(n); k > 0;) { f = sumarDias(f, Math.sign(n)); if (habil(f)) k--; } return `${f}T${hora}:00`; };
  /* Un día del mes anterior (si cae en fin de semana, el lunes) */
  const previo = U.sumarMeses(U.mesActual(), -1);
  const M = (dia: number, hora = '12:00', mes = previo) => { let f = `${mes}-${U.pad(dia)}`; while (!habil(f)) f = sumarDias(f, 1); return `${f}T${hora}:00`; };
  /* Y del mes de antes: para que el cierre tenga con qué comparar */
  const A = (dia: number, hora = '12:00') => M(dia, hora, U.sumarMeses(previo, -1));
  const D = (dias: number) => sumarDias(HOY, dias);
  const en = (f: string) => { reloj = f; };
  const bien = (r: Obj): Obj => { if (r?.error) throw new Error(`${reloj}: ${r.error}`); return r ?? {}; };

  db.usuarios = CUENTAS.filter(c => c.rol !== 'cliente').map(c => ({ id: id[c.clave], nombre: c.nombre, rol: ({ admin_general: 'Administrador', coordinacion: 'Coordinación', tecnico: 'Técnico', fabrica: 'Fábrica' } as Obj)[c.rol], puesto: c.puesto ?? '', zona: c.zona ?? '', telefono: c.telefono ?? '', mail: correo(c.usuario), coordinadorId: c.coordinador ? id[c.coordinador] : '', activo: true }));
  const quien = (c: string) => { const u = db.usuarios.find((x: Obj) => x.id === id[c]); return { id: u.id, nombre: u.nombre, rol: u.rol }; };
  const matias = quien('matias'), rocio = quien('rocio'), li = quien('liwei');
  /* Cada técnico tiene casos propios, así los informes muestran a todos */
  const [cristian, hugo, jonathan, leonardo, ian, marcos, mariano] = ['cristian', 'hugo', 'jonathan', 'leonardo', 'ian', 'marcos', 'mariano'].map(c => quien(c));

  /* ---------- Empresas, contactos, facturación y equipos ---------- */
  en(`${D(-620)}T10:00:00`);
  const g = bien(S.crearCliente({ nombre: 'Gráfica Del Plata', contacto: 'Paula Medina', telefono: '223 555-0100', mail: correo('paula'), localidad: 'Mar del Plata', cuit: '30-00000011-0', razon: 'Gráfica Del Plata S.A.', clasificacion: 'prioridad' }, matias));
  const G = g.cliente.id, paula = g.contacto;
  g.cliente.nota = 'Doble facturación: la imprenta factura por la S.A. y la planta textil por DP Textil.';
  const textil = bien(S.agregarRazon(G, { nombre: 'DP Textil S.R.L.', cuit: '30-00000012-0', domicilio: 'Av. Jara 1450, Mar del Plata' }, matias)).razon;
  const javier = bien(S.agregarContacto(G, { nombre: 'Javier Ortiz', puesto: 'Jefe de producción', telefono: '223 555-0118', mail: correo('javier') }, matias)).contacto;
  bien(S.agregarContacto(G, { nombre: 'Sofía Ledesma', puesto: 'Administración', telefono: '223 555-0127', mail: '' }, matias));
  paula.puesto = 'Compras'; paula.cuentaId = id.paula; javier.cuentaId = id.javier;
  S.razonesDe(G)[0].domicilio = 'Av. Luro 3200, Mar del Plata';
  en(`${D(-450)}T11:00:00`);
  const l = bien(S.crearCliente({ nombre: 'Estampados Litoral', contacto: 'Nicolás Ferreyra', telefono: '341 555-0177', mail: correo('nicolas'), localidad: 'Rosario', cuit: '30-00000021-0', razon: 'Estampados Litoral S.R.L.' }, rocio));
  const E = l.cliente.id, nicolas = l.contacto;
  nicolas.puesto = 'Dueño'; nicolas.cuentaId = id.nicolas; l.cliente.nota = 'Reciben de 8 a 16.';
  S.razonesDe(E)[0].domicilio = 'Bv. Oroño 1500, Rosario';

  const equipo = (cliente: string, coord: Obj, o: Obj, dias: number, anios: number, extra: Obj = {}) => {
    en(`${D(-dias)}T15:00:00`);
    const e = bien(S.agregarEquipo(cliente, { ...o, instalado: D(-dias), garantiaHasta: D(-dias + 365 * anios) }, coord)).equipo;
    bien(S.actualizarEquipo(e.id, { direccion: e.direccion, localidad: e.localidad, uso: extra.uso ?? 0, cabezal: extra.cabezal === false ? '' : D(-dias), pre: { estadoLugar: 'Taller ventilado, sin polvo en suspensión.', electrico: '220 V con térmica propia de 20 A y puesta a tierra.', espacio: '4 × 3 m libres alrededor del equipo.', observaciones: '', ...extra.pre } }, coord));
    bien(S.agregarCodigo(e.id, 'Activación RIP', `RIP-${String(o.serie).replace(/\W/g, '').slice(-6)}-QA`, coord));
    return e;
  };
  const cama = equipo(G, matias, { modelo: 'Cama plana UV 2513', serie: 'CP25-25-0112', lote: 'L2025-03', direccion: 'Av. Champagnat 2150', localidad: 'Mar del Plata', contactoId: javier.id }, 605, 2, { uso: 2140, pre: { electrico: 'Trifásica 380 V, térmica propia de 32 A.', espacio: '6 × 4 m. Ingreso por portón de 3 m.' } });
  const subli = equipo(G, matias, { modelo: 'Plotter de sublimación 4 cabezales', serie: 'PS4-25-0318', lote: 'L2025-09', direccion: 'Ruta 88 km 4,5', localidad: 'Batán', contactoId: javier.id, razonId: textil.id }, 430, 2, { uso: 1320, pre: { observaciones: 'Acceso por camino de tierra: no ir con lluvia fuerte.' } });
  const laser = equipo(G, matias, { modelo: 'Cortadora láser 1,60 × 2,50', serie: 'CL16-23-0098', lote: 'L2023-07', direccion: 'San Martín 3456', localidad: 'Balcarce', contactoId: paula.id }, 600, 1, { uso: 5210, cabezal: false });
  const dtf = equipo(E, rocio, { modelo: 'DTF UV 60 cm', serie: 'DUV6-25-0551', lote: 'L2025-09', direccion: 'Bv. Oroño 1500', localidad: 'Rosario', contactoId: nicolas.id }, 440, 2, { uso: 980 });
  const dtg = equipo(E, rocio, { modelo: 'DTG 2 estaciones', serie: 'DTG2-26-0044', lote: 'L2026-01', direccion: 'Bv. Oroño 1500', localidad: 'Rosario', contactoId: nicolas.id }, 280, 2, { uso: 410 });
  const calandra = equipo(E, rocio, { modelo: 'Calandra 1726', serie: 'CAL17-25-0013', lote: 'L2025-03', direccion: 'Av. Pellegrini 5200', localidad: 'Rosario', contactoId: nicolas.id }, 420, 1, { uso: 1760, cabezal: false });

  /* ---------- Depósito del taller ---------- */
  en(`${M(1, '09:00')}`);
  const stock = (pieza: string, modelos: string, cantidad: number, minimo: number, ubicacion: string, precio: number) => bien(S.agregarStock({ pieza, modelos, cantidad, minimo, ubicacion, precio }, rocio)).stock;
  stock('Damper', 'DTF UV 60 cm, DTF UV 30 cm', 6, 4, 'Estante A1', 18);
  stock('Fuente de alimentación', '', 2, 1, 'Estante B2', 300);
  stock('Placa principal', 'DTG 2 estaciones', 1, 0, 'Cajón 3', 255);
  stock('Sensor de encoder', '', 3, 2, 'Cajón 2', 45);
  stock('Capping', '', 5, 3, 'Estante A2', 15);
  stock('Wiper de limpieza', '', 12, 5, 'Estante A2', 6);
  stock('Cuchilla de corte', '', 4, 2, 'Cajón 1', 12);
  const bomba = stock('Bomba de tinta', 'Cama plana UV 2513', 0, 1, 'Estante B1', 140);

  /* ---------- Piezas para contar cada historia ---------- */
  const actorCliente = (p: Obj) => ({ id: p.id, nombre: p.nombre, rol: 'Cliente' });
  let guia = 2200;
  type Paso = { hacer: () => void; fecha: string };
  const historias: Paso[] = [];
  const contar = (fecha: string, hacer: () => void) => historias.push({ fecha, hacer });

  const abrir = (fecha: string, p: Obj | null, coord: Obj, d: Obj): string => {
    en(fecha);
    const portal = !!p, quienPide = p ?? S.contacto(S.equipo(d.equipoId).contactoId);
    return bien(S.crearCaso({ clienteId: quienPide.clienteId, contactoId: quienPide.id, canal: portal ? 'portal' : 'telefono', fueraDeHorario: portal && !U.enHorario(U.aFecha(fecha)), ...(portal && d.tipo === 'repuesto' ? { archivos: [fotos[historias.length % fotos.length]] } : {}), ...d }, portal ? actorCliente(quienPide) : coord)).caso.id;
  };
  const visita = (o: { alta: string; p?: Obj; coord: Obj; tec: Obj; equipo: Obj; estado: string; descripcion: string; asignada?: string; turno?: string; fin?: string; informe?: string; queda?: string; cierre?: string; primera?: boolean; resolucion?: string }) => contar(o.alta, () => {
    const n = abrir(o.alta, o.p ?? null, o.coord, { tipo: 'visita', equipoId: o.equipo.id, estadoEquipo: o.estado, descripcion: o.descripcion });
    if (!o.asignada) return;
    en(o.asignada); bien(S.asignarVisita(n, o.tec.id, o.turno, o.coord));
    bien(S.registrarWhatsApp(n, { texto: S.textoWhatsApp(S.caso(n)) }, o.coord));
    if (!o.fin) return;
    en(o.turno!); bien(S.llegarASitio(n, o.tec));
    en(o.fin); bien(S.cargarInforme(n, { observaciones: o.informe, operacion: o.queda ?? 'operativo', finalizar: true }, o.tec));
    if (!o.cierre) return;
    en(o.cierre); bien(S.cerrar(n, o.resolucion ?? 'Resuelto en la visita.', o.coord, { primeraVez: o.primera ?? true }));
  });
  const remoto = (o: { alta: string; p?: Obj; coord: Obj; tec: Obj; equipo: Obj; subtipo: string; descripcion: string; agendado?: string; turno?: string; cierre?: string; primera?: boolean }) => contar(o.alta, () => {
    const n = abrir(o.alta, o.p ?? null, o.coord, { tipo: 'remoto', equipoId: o.equipo.id, subtipo: o.subtipo, descripcion: o.descripcion, franjas: ['manana'], horarioNota: '' });
    if (!o.agendado) return;
    en(o.agendado); bien(S.agendarRemoto(n, o.turno, o.tec.id, o.coord));
    if (!o.cierre) return;
    en(o.cierre); bien(S.avanzar(n, 'realizado', o.coord)); bien(S.cerrar(n, o.primera === false ? 'Hizo falta una segunda sesión.' : 'Sesión realizada.', o.coord, { primeraVez: o.primera ?? true }));
  });
  const repuesto = (o: { alta: string; p?: Obj; coord: Obj; equipo: Obj; pieza: string; descripcion: string; revision?: string; derivado?: string; tecnica?: string; respondido?: string; rechazo?: string; despacho?: string; eta?: string; conCargo?: boolean; recibido?: string; cierre?: string; resolucion?: string; costos?: [number, number] }) => contar(o.alta, () => {
    const n = abrir(o.alta, o.p ?? null, o.coord, { tipo: 'repuesto', equipoId: o.equipo.id, pieza: o.pieza, descripcion: o.descripcion });
    if (o.revision) { en(o.revision); bien(S.avanzar(n, 'revision', o.coord)); }
    if (o.derivado) { en(o.derivado); bien(S.derivar(n, { pieza: o.pieza, descripcion: o.tecnica ?? o.descripcion, adjuntos: S.caso(n).adjuntos.map((a: Obj) => a.id) }, o.coord)); }
    if (o.respondido) { en(o.respondido); bien(S.responderFabrica(n, o.rechazo ? 'rechazada' : 'aprobada', o.rechazo ?? 'Aprobado. Enviamos la pieza nueva.', li)); }
    if (o.despacho) { en(o.despacho); guia += 17; bien(S.despachar(n, { guia: o.conCargo ? `GT-26-${guia}` : `AWB 176-4410 ${guia}`, transportista: o.conCargo ? 'Expreso' : 'Courier aéreo', eta: o.eta ?? '' }, o.conCargo ? o.coord : li)); }
    if (o.recibido) { en(o.recibido); bien(S.registrarLlegada(n, o.coord)); }
    if (o.costos) bien(S.guardarCostos(n, o.costos[0], o.costos[1], o.coord));
    if (o.cierre) { en(o.cierre); bien(S.cerrar(n, o.resolucion ?? 'Pieza recibida e instalada.', o.coord)); }
  });

  /* ---------- Dos meses atrás: pocos casos, para comparar ---------- */
  visita({ alta: A(3, '09:30'), p: javier, coord: matias, tec: hugo, equipo: cama, estado: 'con-fallas', descripcion: 'Imprime con bandas en el negro.', asignada: A(3, '15:10'), turno: A(7, '10:00'), fin: A(7, '13:00'), informe: 'Boquillas tapadas. Limpieza profunda; hay que volver a revisar.', queda: 'con-fallas', cierre: A(14, '10:00'), primera: false, resolucion: 'Se resolvió en la segunda visita.' });
  repuesto({ alta: A(6, '10:00'), p: nicolas, coord: rocio, equipo: dtf, pieza: 'Damper', descripcion: 'Pierde el damper del negro.', revision: A(6, '17:30'), derivado: A(7, '09:30'), respondido: A(9, '09:00'), despacho: A(13, '10:00'), eta: A(22).slice(0, 10), recibido: A(27, '11:00'), cierre: A(28, '10:00'), costos: [18, 0] });
  remoto({ alta: A(8, '11:00'), p: nicolas, coord: rocio, tec: marcos, equipo: dtg, subtipo: 'Calibración', descripcion: 'El blanco sale amarillento.', agendado: A(8, '16:40'), turno: A(13, '10:00'), cierre: A(13, '11:00') });
  visita({ alta: A(14, '10:20'), p: nicolas, coord: rocio, tec: mariano, equipo: dtg, estado: 'con-fallas', descripcion: 'La bandeja golpea al volver.', asignada: A(14, '15:30'), turno: A(19, '10:00'), fin: A(19, '12:00'), informe: 'Tope de bandeja flojo. Ajuste y prueba.', cierre: A(20, '09:30') });
  remoto({ alta: A(21, '09:45'), p: paula, coord: matias, tec: jonathan, equipo: subli, subtipo: 'Capacitación', descripcion: 'Uso de perfiles de color.', agendado: A(21, '14:20'), turno: A(23, '10:00'), cierre: A(23, '11:30'), primera: false });

  /* ---------- Mes anterior (todo cerrado) ---------- */
  repuesto({ alta: M(2, '10:10'), p: nicolas, coord: rocio, equipo: dtf, pieza: 'Damper', descripcion: 'El damper del cian pierde tinta.', revision: M(2, '11:25'), derivado: M(2, '11:50'), tecnica: 'Damper de la línea cian con pérdida. Se verificó la presión.', respondido: M(3, '09:15'), despacho: M(6, '10:00'), eta: M(13).slice(0, 10), recibido: M(13, '11:00'), cierre: M(16, '10:30'), costos: [18, 0] });
  visita({ alta: M(3, '09:40'), p: javier, coord: matias, tec: cristian, equipo: cama, estado: 'con-fallas', descripcion: 'Deja líneas blancas cada tanto.', asignada: M(3, '10:55'), turno: M(6, '10:00'), fin: M(6, '12:10'), informe: 'Cabezal 2 con boquillas tapadas. Limpieza y alineación. Probado una hora.', cierre: M(7, '09:20') });
  remoto({ alta: M(5, '15:00'), coord: rocio, tec: ian, equipo: dtg, subtipo: 'Calibración', descripcion: 'Calibración de color para algodón oscuro.', agendado: M(5, '15:06'), turno: M(6, '11:00'), cierre: M(6, '12:00') });
  repuesto({ alta: M(8, '16:20'), p: nicolas, coord: rocio, equipo: dtf, pieza: 'Damper', descripcion: 'Otra vez pierde, ahora en el magenta.', revision: M(9, '10:40'), derivado: M(9, '11:10'), tecnica: 'Damper de la línea magenta con pérdida a los pocos días del cambio anterior.', respondido: M(11, '09:30'), rechazo: 'No cubre: en la foto se ve tinta seca por falta de limpieza.', cierre: M(12, '10:00'), resolucion: 'La fábrica no lo cubrió: se mandó el instructivo de limpieza.' });
  visita({ alta: M(9, '09:05'), p: paula, coord: matias, tec: leonardo, equipo: subli, estado: 'detenido', descripcion: 'No arranca. Estamos parados.', asignada: M(9, '09:40'), turno: M(10, '09:00'), fin: M(10, '13:30'), informe: 'Fuente sin salida de 24 V. Se puso una provisoria; falta la definitiva.', queda: 'con-fallas', cierre: M(13, '10:00'), primera: false, resolucion: 'Se resolvió con una segunda intervención.' });
  repuesto({ alta: M(11, '11:30'), coord: rocio, equipo: dtf, pieza: 'Damper', descripcion: 'Pide dos dampers para tener de reserva.', revision: M(11, '11:35'), despacho: M(12, '16:00'), conCargo: true, eta: M(14).slice(0, 10), recibido: M(14, '12:00'), cierre: M(15, '09:30'), costos: [18, 36], resolucion: 'Entregados e instalados.' });
  remoto({ alta: M(14, '10:20'), p: paula, coord: matias, tec: hugo, equipo: cama, subtipo: 'Capacitación', descripcion: 'Un operador nuevo necesita aprender el RIP.', agendado: M(14, '11:30'), turno: M(16, '10:00'), cierre: M(16, '11:30') });
  contar(M(15, '09:20'), () => {
    en(M(15, '09:20'));
    const n = bien(S.crearCaso({ tipo: 'taller', clienteId: E, contactoId: nicolas.id, equipoId: calandra.id, descripcion: 'No calienta parejo: marca la tela en los bordes.', canal: 'taller', cobertura: 'cargo', accesorios: ['Cable de alimentación'], estadoFisico: 'Sin golpes.' }, rocio)).caso.id;
    en(M(16, '10:00')); bien(S.iniciarTaller(n, { tecnico: mariano.id, prometido: M(24).slice(0, 10), ubicacion: 'Banco 1' }, rocio));
    en(M(16, '15:00')); bien(S.empezarPresupuesto(n, rocio));
    const b = S.caso(n).taller.borrador; b.lineas[0].cantidad = 3; b.lineas.push({ id: 'x', tipo: 'repuesto', detalle: 'Resistencia', cantidad: 1, unitario: 115 });
    bien(S.presupuestar(n, { diagnostico: 'Resistencia del lado derecho cortada.' }, rocio));
    en(M(17, '10:30')); bien(S.responderPresupuesto(n, true, { quien: 'Nicolás Ferreyra', nota: 'Por WhatsApp' }, rocio));
    en(M(20, '17:00')); bien(S.anotarReparacion(n, { tecnico: mariano.id, horas: '3', trabajo: 'Cambio de resistencia y regulación de temperatura.', fecha: M(20).slice(0, 10) }, rocio));
    bien(S.probarTaller(n, rocio));
    en(M(21, '11:00')); bien(S.terminarTaller(n, {}, rocio));
    en(M(22, '16:05')); bien(S.entregarTaller(n, { quien: 'Nicolás Ferreyra', resultado: 'operativo', accesorios: ['Cable de alimentación'], conforme: true }, rocio));
  });
  visita({ alta: M(16, '14:00'), coord: rocio, tec: marcos, equipo: dtg, estado: 'preventivo', descripcion: 'Mantenimiento de los seis meses.', asignada: M(16, '14:05'), turno: M(21, '10:00'), fin: M(21, '12:30'), informe: 'Limpieza general, engrase de guías y test de boquillas correcto.', cierre: M(22, '09:15') });
  repuesto({ alta: M(17, '09:30'), p: javier, coord: matias, equipo: subli, pieza: 'Wiper de limpieza', descripcion: 'El wiper está gastado y mancha.', revision: M(17, '10:15'), despacho: M(18, '15:00'), conCargo: true, eta: M(21).slice(0, 10), recibido: M(21, '10:00'), cierre: M(21, '17:00'), costos: [6, 12] });
  visita({ alta: M(22, '11:00'), p: javier, coord: matias, tec: cristian, equipo: cama, estado: 'con-fallas', descripcion: 'La mesa succiona mal en una zona.', asignada: M(22, '12:10'), turno: M(24, '14:00'), fin: M(24, '16:00'), informe: 'Manguera de vacío suelta en la zona 3. Se reemplazó la abrazadera.', cierre: M(25, '09:00') });

  /* ---------- Mes actual, ya cerrados ---------- */
  visita({ alta: H(-9, '09:30'), p: javier, coord: matias, tec: jonathan, equipo: subli, estado: 'con-fallas', descripcion: 'Los colores salen corridos.', asignada: H(-9, '10:05'), turno: H(-8, '10:00'), fin: H(-8, '12:00'), informe: 'Sensor de encoder sucio. Limpieza y calibración del carro.', cierre: H(-8, '16:00') });
  repuesto({ alta: H(-8, '10:20'), coord: rocio, equipo: dtf, pieza: 'Damper', descripcion: 'Pierde el damper del blanco.', revision: H(-8, '10:25'), despacho: H(-7, '15:00'), conCargo: true, eta: H(-5).slice(0, 10), recibido: H(-5, '11:00'), cierre: H(-4, '10:00'), costos: [18, 36] });
  remoto({ alta: H(-7, '09:50'), p: paula, coord: matias, tec: cristian, equipo: cama, subtipo: 'Migración de datos', descripcion: 'Cambiamos la computadora del RIP.', agendado: H(-7, '10:30'), turno: H(-6, '10:00'), cierre: H(-6, '11:20') });
  visita({ alta: H(-6, '11:00'), p: nicolas, coord: rocio, tec: ian, equipo: dtg, estado: 'con-fallas', descripcion: 'Una estación imprime más claro.', asignada: H(-6, '11:50'), turno: H(-4, '10:00'), fin: H(-4, '12:00'), informe: 'Cabezal descalibrado en altura. Ajuste y prueba en dos remeras.', cierre: H(-3, '09:10') });

  /* ---------- Abiertos hoy ---------- */
  repuesto({ alta: H(-9, '14:10'), p: javier, coord: matias, equipo: subli, pieza: 'Wiper de limpieza', descripcion: 'El wiper nuevo llegó cortado.', revision: H(-9, '15:00'), derivado: H(-9, '15:20'), tecnica: 'Wiper con corte de fábrica en el labio de goma.', respondido: H(-8, '09:40'), despacho: H(-5, '10:30'), eta: H(2).slice(0, 10), costos: [14, 0] });
  repuesto({ alta: H(-5, '10:40'), p: paula, coord: matias, equipo: cama, pieza: 'Filtro de tinta', descripcion: 'El filtro del blanco se satura cada tres días.', revision: H(-5, '11:20'), derivado: H(-5, '11:45'), tecnica: 'Filtro de la línea blanca saturado en 72 horas con tinta nueva. Se descartó tinta vencida.', costos: [9, 0] });
  repuesto({ alta: H(-7, '15:30'), p: nicolas, coord: rocio, equipo: dtf, pieza: 'Capping', descripcion: 'El capping no sella: se secan las boquillas.', revision: H(-7, '16:10'), derivado: H(-7, '16:30'), tecnica: 'Capping deformado, no sella contra el cabezal. Se probó con el resorte nuevo.', respondido: H(-5, '09:00'), costos: [15, 0] });
  visita({ alta: H(-2, '09:15'), p: paula, coord: matias, tec: cristian, equipo: cama, estado: 'detenido', descripcion: 'Se frenó en medio de un trabajo y marca error de eje X.', asignada: H(-2, '09:50'), turno: H(1, '10:00') });
  visita({ alta: H(-3, '10:00'), coord: rocio, tec: ian, equipo: dtf, estado: 'preventivo', descripcion: 'Mantenimiento programado. Revisar por qué rompe tantos dampers.', asignada: H(-3, '10:04'), turno: H(2, '14:30') });
  repuesto({ alta: H(-1, '21:30'), p: javier, coord: matias, equipo: subli, pieza: 'Damper', descripcion: 'Gotea el damper del amarillo. Mañana imprimimos todo el día.' });
  remoto({ alta: H(-1, '20:10'), p: nicolas, coord: rocio, tec: marcos, equipo: dtg, subtipo: 'Consulta previa descontable de la visita', descripcion: 'Queremos saber si conviene cambiar el cabezal.' });
  contar(H(-4, '10:00'), () => {
    en(H(-4, '10:00'));
    const n = bien(S.crearCaso({ tipo: 'taller', clienteId: G, contactoId: paula.id, equipoId: laser.id, descripcion: 'Corta a la mitad de la potencia.', canal: 'taller', cobertura: 'cargo', accesorios: ['Cable de alimentación', 'Caja o embalaje'], estadoFisico: 'Sin golpes. Óptica sucia.', ubicacion: 'Zona de equipos grandes' }, matias)).caso.id;
    en(H(-4, '11:00')); bien(S.iniciarTaller(n, { tecnico: leonardo.id, prometido: H(4).slice(0, 10) }, matias));
    en(H(-3, '12:00')); bien(S.sumarRepuesto(n, { pieza: 'Fuente de alimentación', cantidad: 1 }, matias)); bien(S.reservarTodo(n, matias)); bien(S.empezarPresupuesto(n, matias));
    S.caso(n).taller.borrador.lineas[0].cantidad = 4;
    bien(S.presupuestar(n, { diagnostico: 'Fuente de alta tensión con salida inestable y espejos sucios.' }, matias));
    bien(S.registrarWhatsApp(n, { texto: S.textoWhatsApp(S.caso(n)) }, matias));
  });
  contar(H(-6, '09:40'), () => {
    en(H(-6, '09:40'));
    const n = bien(S.crearCaso({ tipo: 'taller', clienteId: E, contactoId: nicolas.id, equipoId: calandra.id, descripcion: 'Hace ruido al girar el rodillo.', canal: 'taller', cobertura: 'cargo', accesorios: ['Cable de alimentación'], estadoFisico: 'Rayón en la tapa derecha.' }, rocio)).caso.id;
    en(H(-6, '10:30')); bien(S.iniciarTaller(n, { tecnico: marcos.id, prometido: H(1).slice(0, 10), ubicacion: 'Banco 2' }, rocio));
    en(H(-5, '10:00')); bien(S.repararTaller(n, { diagnostico: 'Rodamiento del rodillo con juego. Se repara sin cargo: entró hace un mes.', sinCargo: true }, rocio));
    bien(S.sumarRepuesto(n, { pieza: 'Sensor de encoder', cantidad: 1 }, rocio)); bien(S.reservarTodo(n, rocio));
    en(H(-3, '17:00')); bien(S.anotarReparacion(n, { tecnico: marcos.id, horas: '2,5', trabajo: 'Desarmado y cambio del rodamiento. Falta cambiar el sensor.' }, rocio));
  });

  historias.filter(h => h.fecha <= ahora).sort((a, b) => a.fecha.localeCompare(b.fecha)).forEach(h => h.hacer());
  en(H(-1, '22:40')); bien(S.registrarConsulta(E, nicolas.id, '¿Tienen el manual del RIP en español?', actorCliente(nicolas)));
  en(H(-1, '11:00')); bien(S.reponerStock(bomba.id, { cantidad: 2, proveedor: 'HanColor', eta: H(6).slice(0, 10) }, rocio));

  /* Lo de hace más de dos días ya se leyó; los mails de la historia figuran enviados */
  const viejo = H(-2, '00:00');
  db.novedades.forEach((x: Obj) => { if (x.fecha < viejo) x.leido = true; });
  db.comunicaciones.forEach((w: Obj) => { if (w.canal === 'mail') { w.estado = 'simulado'; w.enviado = w.fecha; w.leido = w.fecha < viejo; } });
  db.casos.forEach((c: Obj) => { const a = db.auditoria.filter((x: Obj) => x.casoId === c.id).map((x: Obj) => x.fecha).sort(); c.actividad = a[a.length - 1]; if (c.avisoCliente && c.avisoCliente.desde < viejo) c.avisoCliente = null; });
  db.auditoria = db.auditoria.slice().sort((a: Obj, b: Obj) => a.fecha.localeCompare(b.fecha)).map((a: Obj) => ({ ...a, quienId: CUENTAS.filter(c => c.nombre === a.quien).map(c => id[c.clave])[0] ?? null }));
  return { db, S };
}
