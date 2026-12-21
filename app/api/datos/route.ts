/* ?desde=N: lo que cambió desde el último pedido (204 si nada). ?caso= | ?cliente= | ?equipo=: su historial completo. */
import { NextResponse } from 'next/server';
import { cambiosDe, hayCambios, historialDe } from '@/servidor/datos';
import { conSesion, responder } from '@/servidor/respuesta';

export const GET = (req: Request) => conSesion(req, null, async sesion => {
  const q = new URL(req.url).searchParams, uuid = (k: string) => (/^[0-9a-f-]{36}$/i.test(q.get(k) ?? '') ? q.get(k) : null);
  if (q.has('caso') || q.has('cliente') || q.has('equipo')) {
    if (!['coordinacion', 'admin_general'].includes(sesion.rol)) return responder({ error: 'Tu usuario no tiene permiso para ver eso.' }, 403);
    return responder({ datos: await historialDe({ caso: q.get('caso')?.slice(0, 40), cliente: uuid('cliente'), equipo: uuid('equipo') }) });
  }
  const desde = Number(q.get('desde') ?? 0);
  if (desde > 0 && !(await hayCambios(desde))) return new NextResponse(null, { status: 204, headers: { 'cache-control': 'private, no-store' } });
  return responder(await cambiosDe(sesion, desde));
});
