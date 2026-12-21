/* Única entrada para cambiar algo: { accion, args, cursor }. Responde el resultado y, en el mismo viaje, los datos actualizados. */
import { ejecutar, reintentarMail } from '@/servidor/acciones';
import { cambiosDe } from '@/servidor/datos';
import { conSesion, origenDe, responder } from '@/servidor/respuesta';

export const maxDuration = 30;

export const POST = (req: Request) => conSesion(req, null, async (sesion, { accion, args, cursor }) => {
  const r = accion === 'reintentarMail'
    ? sesion.rol === 'coordinacion' ? await reintentarMail(String((args as unknown[])?.[0] ?? '')) : { error: 'Tu usuario no tiene permiso para hacer eso.', estado: 403 }
    : await ejecutar(sesion, String(accion ?? ''), args, origenDe(req));
  if (r.error) return responder({ error: r.error, correo: r.correo }, r.estado ?? 422);
  return responder({ resultado: r.resultado ?? {}, correo: r.correo, ...(await cambiosDe(sesion, cursor)) });
});
