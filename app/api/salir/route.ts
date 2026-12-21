import { responder } from '@/servidor/respuesta';
import { clienteDeSesion } from '@/servidor/supabase';

export async function POST(req: Request) {
  if (!['same-origin', null].includes(req.headers.get('sec-fetch-site'))) return responder({ error: 'Pedido de otro sitio.' }, 403);
  await (await clienteDeSesion()).auth.signOut({ scope: 'local' });
  return responder({});
}
