/* Ejecuta una acción del portal de punta a punta:
   permiso por rol → lee lo necesario → corre la regla → compara → guarda todo junto. Si otra persona cambió el mismo dato en
   el medio, vuelve a leer y lo intenta de nuevo: nadie pisa el trabajo de nadie. */
import 'server-only';
import { crearReglas } from '../portal/reglas.js';
import { ACCIONES, casoPropio, type Sesion } from './permisos';
import { clienteDeSesion, clienteServidor } from './supabase';
import { enviarMail } from './correo';
import { sitio } from './config';
import { armarDb, compararConFoto, leerVersiones, ROLES, sacarFoto, type Fila } from './traductor';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Correo = 'enviado' | 'simulado' | 'error';
export type Resultado = { error?: string; estado?: number; resultado?: Fila; correo?: Correo };

/* Lo que la base rechaza por repetido, dicho en castellano */
const REPETIDO: Record<string, string> = {
  cases_guia_unica: 'Esa guía ya está cargada en otro caso.',
  cases_un_ingreso_por_equipo: 'Ese equipo ya está en el taller.',
  equipments_serie_unica: 'Ya hay un equipo con ese número de serie.',
  razon_cuit_unico: 'Ese CUIT ya está cargado en otro cliente.',
  clients_nombre_unico: 'Ya existe un cliente con ese nombre.',
};
export function explicarError(e: { code?: string; message?: string }): string {
  const m = e.message ?? '';
  if (e.code === '23505') { const k = Object.keys(REPETIDO).find(x => m.includes(x)); if (k) return REPETIDO[k]; }
  if (e.code === 'P0001' || e.code === '42501') return m; // mensajes escritos por nosotros en las funciones de la base
  console.error('[acción]', e.code, m);
  return 'No se pudo guardar. Probá de nuevo; si sigue igual, avisale a Coordinación.';
}

/* El navegador manda { subida: id } por cada archivo. Se reemplaza por los datos reales, si esa persona lo subió */
async function resolverArchivos(args: any[], sesion: Sesion): Promise<any[] | string> {
  const es = (x: any) => Array.isArray(x) && x.length > 0 && x.every(y => y && typeof y === 'object' && typeof y.subida === 'string');
  const ids = args.flatMap(a => (es(a) ? a : a && es(a.archivos) ? a.archivos : [])).map((x: any) => x.subida);
  const limpio = (a: any) => (a && typeof a === 'object' && !Array.isArray(a) && 'archivos' in a && !es(a.archivos) ? { ...a, archivos: [] } : a);
  if (!ids.length) return args.map(limpio);
  if (ids.length > 20) return 'Mandá hasta 20 archivos por vez.';
  const { data, error } = await clienteServidor().rpc('leer_subidas', { p_actor: sesion.id, p_ids: ids });
  if (error) return explicarError(error);
  const por = new Map((data as Fila[]).map(x => [x.id, { nombre: x.nombre, tipo: x.tipo, mime: x.mime, tamano: Number(x.tamano), ruta: x.ruta }]));
  if (ids.some((i: string) => !por.has(i))) return 'Un archivo no terminó de subirse: volvé a elegirlo.';
  const cambiar = (l: any[]) => l.map(x => por.get(x.subida));
  return args.map(a => (es(a) ? cambiar(a) : a && es(a.archivos) ? { ...a, archivos: cambiar(a.archivos) } : limpio(a)));
}

/* A la pantalla vuelve solo lo que necesita para seguir: el resto llega con los datos de su rol */
const resumir = (r: Fila): Fila => ({
  ...(r.caso ? { caso: { id: r.caso.id, numero: r.caso.numero, tipo: r.caso.tipo, fueraDeHorario: r.caso.fueraDeHorario } } : {}),
  ...(r.cliente ? { cliente: { id: r.cliente.id, nombre: r.cliente.nombre } } : {}), ...(r.contacto ? { contacto: { id: r.contacto.id } } : {}),
  ...(r.equipo ? { equipo: { id: r.equipo.id } } : {}), ...(r.razon ? { razon: { id: r.razon.id } } : {}),
  ...Object.fromEntries(['numero', 'n', 'toma', 'casos', 'clientes', 'equipos'].filter(k => ['string', 'number'].includes(typeof r[k])).map(k => [k, r[k]])),
});

export async function ejecutar(sesion: Sesion, nombre: string, entrada: unknown, origen: string): Promise<Resultado> {
  const def = Object.hasOwn(ACCIONES, nombre) ? ACCIONES[nombre] : null;
  if (!def) return { error: 'Esa acción no existe.', estado: 404 };
  if (!def.roles.includes(sesion.rol)) return { error: 'Tu usuario no tiene permiso para hacer eso.', estado: 403 };
  const pedida = Array.isArray(entrada) ? entrada : [];
  const ajustada = def.ajustar ? def.ajustar(pedida, sesion) : pedida;
  if (typeof ajustada === 'string') return { error: ajustada };
  const args = await resolverArchivos(ajustada, sesion);
  if (typeof args === 'string') return { error: args };

  const base = clienteServidor(), contexto = def.contexto(args, sesion);
  for (let intento = 0; intento < 6; intento++) {
    if (intento) await new Promise(r => setTimeout(r, 25 * intento + Math.random() * 60));
    const { data: filas, error } = await base.rpc('contexto_accion', { p: contexto });
    if (error) return { error: explicarError(error), estado: 500 };
    const db = armarDb(filas as Fila);
    const foto = sacarFoto(db), versiones = leerVersiones(filas as Fila);
    const S = crearReglas(db, { sitio: sitio(origen) }) as Record<string, any>;
    if ((contexto.casos ?? []).some(n => !casoPropio(S.caso(n), sesion))) return { error: 'No encontramos el caso.', estado: 404 };

    /* Para un cliente, quien actúa es la persona de contacto de su empresa */
    const actor = { id: sesion.rol === 'cliente' ? sesion.contacto : sesion.id, nombre: sesion.nombre, rol: ROLES[sesion.rol] };
    const lista = [...args];
    if (def.actor >= 0) lista[def.actor] = actor;
    let r: Fila;
    try { r = S[nombre](...lista) ?? {}; } catch (e) { console.error(`[acción ${nombre}]`, e); return { error: 'Faltan datos para hacer eso. Recargá la página y probá de nuevo.', estado: 400 }; }
    if (r.error) return { error: r.error };

    const cambios = compararConFoto(db, foto, versiones);
    if (!cambios.insertar.length && !cambios.actualizar.length && !cambios.acciones.length) return { resultado: resumir(r) };
    const { error: falla } = await base.rpc('aplicar_cambios', { p_actor: sesion.id, p_cambios: cambios });
    if (!falla) {
      const mails = cambios.insertar.filter(x => x.tabla === 'communications' && x.fila.channel === 'mail').map(x => x.fila);
      /* Se espera la respuesta del correo: quien lo pidió ve si salió, y si no, lo puede reintentar desde Comunicaciones */
      return { resultado: resumir(r), ...(mails.length ? { correo: await mandar(mails) } : {}) };
    }
    if (falla.code !== '40001' && falla.code !== '40P01' && !/conflicto/.test(falla.message ?? '')) return { error: explicarError(falla) };
  }
  return { error: 'Otra persona está cambiando lo mismo en este momento. Esperá un segundo y probá de nuevo.', estado: 409 };
}

async function mandar(mails: Fila[]): Promise<Correo> {
  const base = clienteServidor();
  const estados = await Promise.all(mails.map(async w => {
    const { estado, error } = await enviarMail(w);
    const { error: e } = await base.rpc('anotar_envio', { p_id: w.id, p_estado: estado, p_error: error });
    if (e) console.error('[correo] no se pudo anotar el resultado', e.message);
    return estado;
  }));
  return estados.includes('error') ? 'error' : estados.includes('simulado') ? 'simulado' : 'enviado';
}

/* Un mail que no salió (o que quedó a mitad de camino) se puede mandar de nuevo */
export async function reintentarMail(id: string): Promise<Resultado> {
  const { data } = await (await clienteDeSesion()).from('communications').select('id, recipient, subject, body, case_number, status, channel').eq('id', id).maybeSingle();
  if (!data || data.channel !== 'mail') return { error: 'No encontramos ese mail.', estado: 404 };
  if (!['pendiente', 'error', 'simulado'].includes(data.status)) return { error: 'Ese mail ya se había enviado.' };
  const correo = await mandar([data]);
  return correo === 'error' ? { error: 'El mail volvió a fallar. Revisá la cuenta de HanColor y la configuración del correo.', correo } : { resultado: {}, correo };
}

/* Para lo que hace el servidor en nombre de la persona fuera de las reglas (por ejemplo, anotar una consulta a Claude) */
export async function registrar(sesion: Sesion, accion: string, detalle: string) {
  const { error } = await clienteServidor().rpc('aplicar_cambios', { p_actor: sesion.id, p_cambios: { acciones: [{ accion, detalle }] } });
  if (error) console.error('[historial]', error.message);
}
