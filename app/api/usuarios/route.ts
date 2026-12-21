/* Alta, cambios y enlaces de acceso. Solo el Administrador General (lo vuelve a controlar la base). */
import { cambiarCuenta, crearCuenta, nuevoEnlace } from '@/servidor/cuentas';
import { cambiosDe } from '@/servidor/datos';
import { conSesion, origenDe, responder } from '@/servidor/respuesta';

export const POST = (req: Request) => conSesion(req, ['admin_general'], async (sesion, { hacer, id, datos, cursor }) => {
  const d = (datos && typeof datos === 'object' ? datos : {}) as Record<string, unknown>, quien = String(id ?? '');
  if (hacer !== 'crear' && !/^[0-9a-f-]{36}$/i.test(quien)) return responder({ error: 'No encontramos esa cuenta.' }, 404);
  const r = hacer === 'crear' ? await crearCuenta(sesion, d, origenDe(req)) : hacer === 'cambiar' ? await cambiarCuenta(sesion, quien, d) : hacer === 'enlace' ? await nuevoEnlace(quien, origenDe(req)) : { error: 'Esa acción no existe.' };
  if (r.error) return responder({ error: r.error }, 422);
  return responder({ resultado: r, ...(await cambiosDe(sesion, cursor)) });
});
