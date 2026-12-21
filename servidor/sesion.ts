/* Quién está del otro lado. El rol sale siempre de la base (tabla profiles), nunca de lo que mande el navegador. */
import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { clienteDeSesion } from './supabase';
import { ESPACIO, faltantes } from './config';
import type { Rol, Sesion } from './permisos';

/* Nulo si no hay sesión, si venció o si la cuenta está desactivada */
export const leerSesion = cache(async (): Promise<Sesion | null> => {
  if (faltantes().length) return null;
  const s = await clienteDeSesion();
  const { data: firma } = await s.auth.getClaims(); // verifica la firma del token: una cookie inventada no pasa
  if (!firma?.claims?.sub) return null;
  const { data } = await s.rpc('mi_sesion');
  return (data as Sesion | null) ?? null;
});

/* Para las páginas: cada rol entra solo a su espacio */
export async function exigirRol(rol: Rol): Promise<Sesion> {
  const sesion = await leerSesion();
  if (!sesion) redirect('/');
  if (sesion.rol !== rol) redirect(ESPACIO[sesion.rol]);
  return sesion;
}
