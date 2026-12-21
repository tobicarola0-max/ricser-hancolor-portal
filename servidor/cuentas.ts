/* Cuentas de acceso: las crea y las maneja el Administrador General.
   Nadie escribe ni recibe claves ajenas: cada persona elige la suya con un enlace que se le pasa por WhatsApp o mail. */
import 'server-only';
import { explicarError } from './acciones';
import { sitio } from './config';
import { clienteServidor } from './supabase';
import type { Rol, Sesion } from './permisos';

type Datos = Record<string, unknown>;
type Respuesta = { error?: string; id?: string; enlace?: string };
const ROLES: Rol[] = ['admin_general', 'coordinacion', 'tecnico', 'fabrica', 'cliente'];
const CAMPOS = { rol: 'role', nombre: 'full_name', correo: 'email', puesto: 'position', telefono: 'phone', zona: 'zone', empresaId: 'client_id', coordinadorId: 'coordinator_id', activo: 'active', contactoId: 'contact_id' } as const;

const limpiar = (d: Datos) => Object.fromEntries(Object.entries(CAMPOS).filter(([k]) => d[k] !== undefined).map(([k, col]) => {
  const v = typeof d[k] === 'string' ? (d[k] as string).trim().slice(0, 200) : d[k];
  return [col, ['client_id', 'coordinator_id', 'contact_id'].includes(col) ? v || null : col === 'email' ? String(v).toLowerCase() : v];
}));
const revisar = (d: Datos, nueva: boolean) => {
  if ((nueva || d.nombre !== undefined) && String(d.nombre ?? '').trim().length < 2) return 'Escribí el nombre y apellido.';
  if ((nueva || d.correo !== undefined) && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(d.correo ?? '').trim())) return 'Escribí un mail válido: es con lo que va a ingresar.';
  if ((nueva || d.rol !== undefined) && !ROLES.includes(d.rol as Rol)) return 'Elegí el rol.';
  return '';
};

/* Enlace para elegir la clave. Se abre en /clave y recién se gasta al guardar: la vista previa de WhatsApp no lo quema */
async function enlaceDeClave(correo: string, origen: string): Promise<string> {
  const { data, error } = await clienteServidor().auth.admin.generateLink({ type: 'recovery', email: correo });
  if (error || !data.properties?.hashed_token) throw error ?? new Error('sin token');
  return `${sitio(origen)}/clave?token_hash=${encodeURIComponent(data.properties.hashed_token)}&type=recovery`;
}

export async function crearCuenta(admin: Sesion, d: Datos, origen: string): Promise<Respuesta> {
  const falta = revisar(d, true);
  if (falta) return { error: falta };
  const base = clienteServidor(), correo = String(d.correo).trim().toLowerCase();
  const azar = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('base64url'); // clave provisoria que no conoce nadie
  const { data, error } = await base.auth.admin.createUser({ email: correo, password: `${azar}Aa1!`, email_confirm: true });
  if (error) return { error: error.code === 'email_exists' || /already/i.test(error.message) ? 'Ya hay una cuenta con ese mail.' : 'No se pudo crear la cuenta. Revisá el mail y probá de nuevo.' };
  const { error: falla } = await base.rpc('guardar_cuenta', { p_actor: admin.id, p_id: data.user.id, p_datos: { ...limpiar(d), active: true } });
  if (falla) {
    await base.auth.admin.deleteUser(data.user.id); // no llegó a existir en el portal: se deshace el alta
    return { error: explicarError(falla) };
  }
  return { id: data.user.id, enlace: await enlaceDeClave(correo, origen) };
}

export async function cambiarCuenta(admin: Sesion, id: string, d: Datos): Promise<Respuesta> {
  const falta = revisar(d, false);
  if (falta) return { error: falta };
  const base = clienteServidor(), datos = limpiar(d);
  if (datos.email !== undefined) {
    const { error } = await base.auth.admin.updateUserById(id, { email: String(datos.email), email_confirm: true });
    if (error) return { error: /already|exists/i.test(error.message) ? 'Ya hay una cuenta con ese mail.' : 'No se pudo cambiar el mail.' };
  }
  const { error } = await base.rpc('guardar_cuenta', { p_actor: admin.id, p_id: id, p_datos: datos });
  if (error) return { error: explicarError(error) };
  /* Al desactivar, además de no ver nada, no puede volver a ingresar ni renovar la sesión */
  if (datos.active !== undefined) await base.auth.admin.updateUserById(id, { ban_duration: datos.active ? 'none' : '876000h' });
  return { id };
}

export async function nuevoEnlace(id: string, origen: string): Promise<Respuesta> {
  const { data } = await clienteServidor().from('profiles').select('email, active').eq('id', id).maybeSingle();
  if (!data?.email) return { error: 'Esa cuenta no tiene mail.' };
  if (!data.active) return { error: 'La cuenta está desactivada: activala primero.' };
  return { id, enlace: await enlaceDeClave(data.email, origen) };
}
