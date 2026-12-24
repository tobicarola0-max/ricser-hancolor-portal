/* Qué puede hacer cada rol. Cada acción del portal está acá o no existe: el servidor rechaza cualquier otro nombre.
   La base vuelve a controlar lo mismo por su cuenta (app.verificar_escritura). */
import { U } from '../portal/util.js';
import type { Fila } from './traductor.ts';

export type Rol = 'admin_general' | 'coordinacion' | 'tecnico' | 'fabrica' | 'cliente';
export type Sesion = { id: string; rol: Rol; nombre: string; correo: string; puesto: string; zona: string; telefono: string; empresa: string | null; contacto: string | null };
/* Qué hay que leer para decidir. Lo interpreta la función contexto_accion de la base */
export type Contexto = { casos?: string[]; clientes?: string[]; maestros?: boolean; taller?: boolean; pieza?: string; avisos?: string[]; consulta?: string; comunicacion?: string; consultasTec?: boolean };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Args = any[];
type Accion = {
  roles: Rol[];
  actor: number;                                         // en qué posición espera la regla a quien hace la acción (-1: no lo usa)
  contexto: (a: Args, s: Sesion) => Contexto;
  ajustar?: (a: Args, s: Sesion) => Args | string;       // fuerza lo que esa persona no puede elegir; un texto es un error
};

const RICSER: Rol[] = ['coordinacion'];
const texto = (v: unknown, max = 5000) => String(v ?? '').slice(0, max);
const elCaso = (a: Args): Contexto => ({ casos: [texto(a[0], 40)] });
const casoTaller = (a: Args): Contexto => ({ casos: [texto(a[0], 40)], taller: true });
const elCliente = (a: Args): Contexto => ({ clientes: [texto(a[0], 40)] });
const todo = (): Contexto => ({ maestros: true });
const deposito = (): Contexto => ({ taller: true });
const coord = (actor: number, contexto: Accion['contexto'] = elCaso): Accion => ({ roles: RICSER, actor, contexto });
const soloCampos = (o: Fila, campos: string[]): Fila => Object.fromEntries(campos.filter(k => o && o[k] !== undefined).map(k => [k, o[k]]));

export const ACCIONES: Record<string, Accion> = {
  /* Casos */
  crearCaso: { roles: ['coordinacion', 'cliente'], actor: 1, contexto: (a, s) => ({ clientes: [s.rol === 'cliente' ? s.empresa! : texto(a[0]?.clienteId, 40)] }),
    ajustar: ([d], s) => {
      if (s.rol === 'cliente') {
        if (!s.empresa || !s.contacto) return 'Tu cuenta no está enlazada a una empresa. Avisale a Coordinación.';
        /* El cliente no elige a nombre de quién, por qué canal ni en qué horario entra su pedido */
        return [{ ...soloCampos(d, ['tipo', 'equipoId', 'pieza', 'descripcion', 'subtipo', 'estadoEquipo', 'franjas', 'horarioNota', 'razonId', 'archivos']), clienteId: s.empresa, contactoId: s.contacto, canal: 'portal', fueraDeHorario: !U.enHorario(new Date()) }];
      }
      return [{ ...d, canal: d?.canal === 'taller' ? 'taller' : 'telefono', fueraDeHorario: false, origenId: '' }];
    } },
  mensaje: { roles: ['coordinacion', 'cliente', 'fabrica'], actor: 3, contexto: elCaso, ajustar: (a, s) => [a[0], s.rol === 'cliente' ? 'cliente' : s.rol === 'fabrica' ? 'fabrica' : ['cliente', 'interno', 'fabrica'].includes(a[1]) ? a[1] : 'interno', texto(a[2]), null, { fueraDeHorario: s.rol === 'cliente' && !U.enHorario(new Date()) }] },
  adjuntar: { roles: ['coordinacion', 'cliente'], actor: 2, contexto: elCaso },
  compartir: coord(3),
  derivar: coord(2),
  responderFabrica: { roles: ['fabrica'], actor: 3, contexto: elCaso },
  despachar: { roles: ['coordinacion', 'fabrica'], actor: 2, contexto: elCaso },
  registrarLlegada: coord(1, casoTaller),
  asignarVisita: coord(3),
  agendarRemoto: coord(3),
  avanzar: coord(2),
  cambiarPrioridad: coord(2),
  llegarASitio: { roles: ['tecnico'], actor: 1, contexto: elCaso },
  cargarInforme: { roles: ['tecnico'], actor: 2, contexto: elCaso },
  notaTaller: { roles: ['tecnico'], actor: 2, contexto: elCaso },
  /* Lo que hace el técnico desde su servicio: fotos, cierre y reporte de garantía (llega derivado a HanColor) */
  cargarFotos: { roles: ['tecnico', 'coordinacion'], actor: 3, contexto: elCaso },
  cerrarCasoTecnico: { roles: ['tecnico'], actor: 2, contexto: elCaso },
  reportarGarantia: { roles: ['tecnico'], actor: 2, contexto: elCaso },
  reasignarTecnico: coord(2),
  cargarReclamo: coord(2),
  /* Consultas entre técnicos: solo el equipo técnico */
  abrirConsultaTec: { roles: ['tecnico'], actor: 1, contexto: a => (a[0]?.casoId ? { casos: [texto(a[0].casoId, 40)], consultasTec: true } : { consultasTec: true }) },
  responderConsultaTec: { roles: ['tecnico'], actor: 2, contexto: () => ({ consultasTec: true }) },
  resolverConsultaTec: { roles: ['tecnico'], actor: 1, contexto: () => ({ consultasTec: true }) },
  /* Pedido de repuestos a HanColor: Ricser lo pide desde la reparación y la fábrica lo despacha */
  pedirAHanColor: coord(2, casoTaller),
  despacharPedido: { roles: ['fabrica'], actor: 2, contexto: () => ({}) },
  asignarTaller: coord(2, casoTaller),
  cerrar: coord(2),
  guardarCostos: coord(3),
  registrarCobro: coord(2),
  posponer: { ...coord(2), ajustar: a => [a[0], Math.min(24 * 30, Math.max(1, Number(a[1]) || 24)), null] },
  /* Avisos */
  registrarWhatsApp: coord(2),
  avisoGrupo: coord(1),
  enviarProgramado: coord(1, a => ({ comunicacion: texto(a[0], 40) })),
  recordarPorMail: coord(1),
  leerAvisos: { roles: ['coordinacion', 'fabrica'], actor: -1, contexto: a => ({ avisos: (Array.isArray(a[0]) ? a[0] : []).slice(0, 200).map((x: unknown) => texto(x, 40)) }) },
  registrarConsulta: { roles: ['cliente'], actor: 3, contexto: (_, s) => ({ clientes: [s.empresa!] }), ajustar: (a, s) => (s.empresa && s.contacto ? [s.empresa, s.contacto, texto(a[2]), null] : 'Tu cuenta no está enlazada a una empresa. Avisale a Coordinación.') },
  atenderConsulta: coord(2, a => ({ consulta: texto(a[0], 40) })),
  /* Clientes, facturación y equipos */
  hacerPrincipal: coord(1, todo),
  facturarCaso: coord(2),
  facturarEquipo: coord(2, todo),
  agregarRazon: coord(2, todo),
  clasificar: coord(2, elCliente),
  asignarCoordinador: coord(2, elCliente),
  actualizarEquipo: coord(2, todo),
  agregarCodigo: coord(3, todo),
  agregarContacto: coord(2, elCliente),
  /* Coordinación crea clientes para su cartera; el Administrador, al darles acceso, elige quién los atiende */
  crearCliente: { roles: ['coordinacion', 'admin_general'], actor: 1, contexto: todo, ajustar: ([d], s) => [{ ...d, coordinadorId: s.rol === 'admin_general' ? texto(d?.coordinadorId, 40) : s.id }, null] },
  agregarEquipo: coord(2, todo),
  importar: { ...coord(1, todo), ajustar: a => (Array.isArray(a[0]) && a[0].length <= 2000 ? [a[0], null] : 'Importá hasta 2.000 filas por vez.') },
  unificarPieza: coord(2, a => ({ pieza: texto(a[0], 200) })),
  /* Taller y depósito */
  iniciarTaller: coord(2, casoTaller),
  repararTaller: coord(2, casoTaller),
  retomarTaller: coord(1, casoTaller),
  probarTaller: coord(1, casoTaller),
  terminarTaller: coord(2, casoTaller),
  cambiarPromesa: coord(3),
  ubicarTaller: coord(2),
  entregarTaller: coord(2),
  sumarRepuesto: coord(2, casoTaller),
  reservarRepuesto: coord(2, casoTaller),
  reservarTodo: coord(1, casoTaller),
  pedirRepuestoTaller: coord(3, casoTaller),
  recibirRepuestoTaller: coord(2, casoTaller),
  liberarRepuesto: coord(2, casoTaller),
  guardarBorrador: coord(2),
  presupuestar: coord(2, casoTaller),
  responderPresupuesto: coord(3, casoTaller),
  anotarReparacion: coord(2, casoTaller),
  agregarStock: coord(1, deposito),
  ajustarStock: coord(2, deposito),
  reponerStock: coord(2, deposito),
  llegoReposicion: coord(1, deposito),
};

/* ¿Ese caso le corresponde a esta persona? Si no, para ella no existe */
export function casoPropio(c: Fila | undefined, s: Sesion): boolean {
  if (!c) return false;
  if (s.rol === 'coordinacion') return true;
  if (s.rol === 'cliente') return c.clienteId === s.empresa && c.tipo !== 'insumos';
  if (s.rol === 'tecnico') return c.tecnicoId === s.id && ['visita', 'remoto', 'taller'].includes(c.tipo);
  if (s.rol === 'fabrica') return !!c.fabrica;
  return false;
}
