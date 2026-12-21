/* Lo común de las rutas de la API: solo se aceptan pedidos que salen de nuestras páginas, y nada queda guardado en caché. */
import 'server-only';
import { NextResponse } from 'next/server';
import { clienteServidor } from './supabase';
import { leerSesion } from './sesion';
import type { Rol, Sesion } from './permisos';

export const responder = (cuerpo: unknown, estado = 200) => NextResponse.json(cuerpo, { status: estado, headers: { 'cache-control': 'private, no-store' } });
/* La dirección con la que entró la persona (detrás de Vercel, req.url puede traer otra) */
export const origenDeCabeceras = (h: Headers) => { const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000'; return `${h.get('x-forwarded-proto')?.split(',')[0] ?? (/^(localhost|127\.)/.test(host) ? 'http' : 'https')}://${host}`; };
export const origenDe = (req: Request) => origenDeCabeceras(req.headers);
export const ipDe = (cabeceras: Headers) => cabeceras.get('x-forwarded-for')?.split(',')[0].trim() || cabeceras.get('x-real-ip') || 'local';

/* Las cookies no viajan en pedidos de otros sitios (SameSite), y además se controla de dónde sale cada uno */
const deOtroSitio = (req: Request) => {
  const s = req.headers.get('sec-fetch-site');
  if (s) return s !== 'same-origin';
  const o = req.headers.get('origin');
  try { return !!o && new URL(o).host !== req.headers.get('host'); } catch { return true; }
};

type Dentro = (sesion: Sesion, cuerpo: Record<string, unknown>) => Promise<NextResponse>;
export async function conSesion(req: Request, roles: Rol[] | null, hacer: Dentro, maximo = 1_500_000): Promise<NextResponse> {
  if (req.method !== 'GET' && deOtroSitio(req)) return responder({ error: 'Pedido de otro sitio.' }, 403);
  const sesion = await leerSesion();
  if (!sesion) return responder({ error: 'Tu sesión venció. Volvé a ingresar.', salir: true }, 401);
  if (roles && !roles.includes(sesion.rol)) return responder({ error: 'Tu usuario no tiene permiso para hacer eso.' }, 403);
  let cuerpo: Record<string, unknown> = {};
  if (req.method !== 'GET') {
    const texto = await req.text();
    if (texto.length > maximo) return responder({ error: 'Son demasiados datos para un solo pedido.' }, 413);
    try { cuerpo = JSON.parse(texto || '{}'); } catch { return responder({ error: 'El pedido llegó incompleto.' }, 400); }
    if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return responder({ error: 'El pedido llegó incompleto.' }, 400);
  }
  try { return await hacer(sesion, cuerpo); } catch (e) {
    console.error('[api]', new URL(req.url).pathname, e);
    return responder({ error: 'El portal no pudo responder. Probá de nuevo en un momento.' }, 500);
  }
}

/* Límite de intentos, compartido entre todas las instancias porque se cuenta en la base */
export async function permitido(clave: string, maximo: number, segundos: number): Promise<boolean> {
  const { data, error } = await clienteServidor().rpc('permitir', { p_clave: clave.slice(0, 200), p_maximo: maximo, p_segundos: segundos });
  if (error) { console.error('[límite]', error.message); return true; }
  return data === true;
}
