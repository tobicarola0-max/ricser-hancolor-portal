/* Informes del Administrador General. Los calcula la base, que también rechaza a cualquier otro rol. */
import { conSesion, responder } from '@/servidor/respuesta';
import { clienteDeSesion } from '@/servidor/supabase';

export const GET = (req: Request) => conSesion(req, ['admin_general'], async () => {
  const mes = new URL(req.url).searchParams.get('mes') ?? '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return responder({ error: 'Elegí un mes.' }, 400);
  const { data, error } = await (await clienteDeSesion()).rpc('informe_gestion', { p_mes: mes });
  if (error) throw new Error(`informe_gestion: ${error.code} ${error.message}`);
  return responder(data);
});
