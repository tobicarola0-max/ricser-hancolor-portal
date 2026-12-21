/* Lo que ve cada rol. Se pide con la sesión de la persona: la base recorta filas y columnas antes de mandar nada. */
import 'server-only';
import { clienteDeSesion } from './supabase';
import { armarDb, armarFabrica, leerFilas, type Db, type Fila } from './traductor';
import type { Sesion } from './permisos';

const LECTURA = { coordinacion: 'portal_ricser', admin_general: 'portal_ricser', tecnico: 'portal_tecnico', cliente: 'portal_cliente', fabrica: 'portal_fabrica' } as const;
export type Entrega = { completo: boolean; datos: Db; cursor: number };

async function pedir(fn: string, args?: Fila): Promise<Fila> {
  const { data, error } = await (await clienteDeSesion()).rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.code} ${error.message}`);
  return (data as Fila | null) ?? {};
}

export async function datosDe(sesion: Sesion): Promise<Entrega> {
  const f = await pedir(LECTURA[sesion.rol]);
  return { completo: true, datos: sesion.rol === 'fabrica' ? armarFabrica(f) : armarDb(f), cursor: Number(f.cursor ?? 0) };
}

/* Qué cambió desde el último pedido. Coordinación recibe solo lo nuevo; los demás, su lista completa (es corta) */
export async function cambiosDe(sesion: Sesion, cursor: unknown): Promise<Entrega> {
  const desde = Number(cursor);
  if (!['coordinacion', 'admin_general'].includes(sesion.rol) || !(desde > 0)) return datosDe(sesion);
  const f = await pedir('cambios_ricser', { p_desde: desde });
  return f.demasiados ? datosDe(sesion) : { completo: false, datos: leerFilas(f), cursor: Number(f.cursor ?? desde) };
}

export async function hayCambios(cursor: number): Promise<boolean> {
  const { data } = await (await clienteDeSesion()).rpc('ultimo_cambio');
  return Number(data ?? 0) !== cursor;
}

/* Historial completo de un caso, un cliente o un equipo (al entrar solo viaja lo reciente) */
export const historialDe = async (p: { caso?: string | null; cliente?: string | null; equipo?: string | null }): Promise<Db> =>
  leerFilas(await pedir('historial_ricser', { p_caso: p.caso || null, p_cliente: p.cliente || null, p_equipo: p.equipo || null }));
