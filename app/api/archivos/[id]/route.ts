/* Abre un archivo: la base dice si esa persona lo puede ver y recién ahí se arma un enlace que vence a la hora. */
import { NextResponse } from 'next/server';
import { BUCKET } from '@/servidor/config';
import { conSesion, responder } from '@/servidor/respuesta';
import { clienteDeSesion, clienteServidor } from '@/servidor/supabase';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return conSesion(req, null, async () => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return responder({ error: 'No encontramos ese archivo.' }, 404);
    const { data } = await (await clienteDeSesion()).rpc('adjunto_visible', { p_id: id });
    if (!data) return responder({ error: 'No encontramos ese archivo.' }, 404);
    const { data: firmado, error } = await clienteServidor().storage.from(BUCKET).createSignedUrl(data.ruta, 3600);
    if (error) throw error;
    return NextResponse.redirect(firmado.signedUrl, { status: 302, headers: { 'cache-control': 'private, max-age=300' } });
  });
}
