/* Seguimiento sin ingresar: con el número de caso. La base devuelve solo lo que se puede contar en público. */
import 'server-only';
import { headers } from 'next/headers';
import { Recorrido } from '../portal/recorrido.js';
import { crearReglas } from '../portal/reglas.js';
import { ipDe, permitido } from './respuesta';
import { clienteServidor } from './supabase';
import { armarDb, type Fila } from './traductor';

export type Seguimiento = { estado: 'encontrado'; html: string } | { estado: 'no-existe' | 'muchos-intentos' | 'falla' };

export async function seguir(codigo: string): Promise<Seguimiento> {
  /* 30 consultas por minuto alcanzan para cualquier persona y frenan a quien quiera probar números en serie */
  if (!(await permitido(`seguimiento:${ipDe(await headers())}`, 30, 60))) return { estado: 'muchos-intentos' };
  const { data, error } = await clienteServidor().rpc('seguimiento_publico', { p_codigo: codigo.slice(0, 60) });
  if (error) { console.error('[seguimiento]', error.message); return { estado: 'falla' }; }
  const f = data as Fila | null, caso = f?.cases?.[0];
  if (!f || !caso) return { estado: 'no-existe' };
  const db = armarDb({ ...f, clients: [{ id: caso.client_id, name: '', locality: 'tu equipo' }], equipments: (f.equipments ?? []).map((e: Fila) => ({ ...e, locality: 'tu equipo' })) });
  const S = crearReglas(db);
  return { estado: 'encontrado', html: Recorrido.panel(S.recorridoCliente(S.vistaCliente(db.casos[0]), { publico: true })) };
}
