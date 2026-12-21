'use server';
/* Ingreso, recuperación y cambio de clave. Todo pasa en el servidor: el navegador nunca recibe el token de la sesión. */
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ESPACIO, faltantes, sitio } from './config';
import { ipDe, origenDeCabeceras, permitido } from './respuesta';
import { clienteDeSesion } from './supabase';
import type { Sesion } from './permisos';

export type Estado = { error?: string; ok?: string; correo?: string };
const MINIMO = 10;
const correoDe = (d: FormData) => String(d.get('correo') ?? '').trim().toLowerCase().slice(0, 200);
/* Sin los espacios de las puntas: al copiarla de un archivo o de WhatsApp suelen venir pegados. Se hace igual al elegirla */
const claveDe = (d: FormData, campo = 'clave') => String(d.get(campo) ?? '').trim();
const origen = async () => origenDeCabeceras(await headers());

export async function ingresar(_: Estado, d: FormData): Promise<Estado> {
  const correo = correoDe(d), clave = claveDe(d), volver = String(d.get('volver') ?? '');
  if (!correo || !clave) return { error: 'Completá tu mail y tu clave.', correo };
  if (faltantes().length) return { error: 'El portal todavía no está conectado a la base de datos.', correo };
  const ip = ipDe(await headers());
  if (!(await permitido(`ingreso:${ip}`, 60, 900)) || !(await permitido(`ingreso:${ip}:${correo}`, 8, 900))) return { error: 'Demasiados intentos seguidos. Esperá 15 minutos o pedí un enlace para cambiar la clave.', correo };
  const s = await clienteDeSesion();
  const { error } = await s.auth.signInWithPassword({ email: correo, password: clave });
  if (error) {
    if (error.code === 'user_banned') return { error: 'Tu cuenta está desactivada. Hablá con Ricser.', correo };
    if (error.status && error.status >= 500) return { error: 'No pudimos conectar con el servidor. Probá de nuevo en un momento.', correo };
    return { error: 'El mail o la clave no coinciden.', correo };
  }
  const { data } = await s.rpc('mi_sesion');
  const sesion = data as Sesion | null;
  if (!sesion) { await s.auth.signOut({ scope: 'local' }); return { error: 'Tu cuenta está desactivada. Hablá con Ricser.', correo }; }
  const espacio = ESPACIO[sesion.rol];
  redirect(volver === espacio || volver.startsWith(`${espacio}/`) || volver.startsWith(`${espacio}?`) ? volver : espacio);
}

export async function pedirEnlace(_: Estado, d: FormData): Promise<Estado> {
  const correo = correoDe(d);
  if (!/^\S+@\S+\.\S+$/.test(correo)) return { error: 'Escribí el mail con el que ingresás.', correo };
  if (faltantes().length) return { error: 'El portal todavía no está conectado a la base de datos.', correo };
  if (!(await permitido(`recuperar:${ipDe(await headers())}`, 6, 3600))) return { error: 'Ya pediste varios enlaces. Esperá un rato y probá de nuevo.', correo };
  const { error } = await (await clienteDeSesion()).auth.resetPasswordForEmail(correo, { redirectTo: `${sitio(await origen())}/auth/confirmar` });
  if (error) console.error('[recuperar]', error.code, error.message);
  /* Siempre la misma respuesta: no se dice si ese mail tiene cuenta o no */
  return { ok: 'Si ese mail tiene una cuenta, te llega un enlace en unos minutos. Revisá también el correo no deseado.' };
}

export async function guardarClave(_: Estado, d: FormData): Promise<Estado> {
  const clave = claveDe(d), token = String(d.get('token_hash') ?? ''), tipo = d.get('type') === 'invite' ? 'invite' : 'recovery';
  if (clave.length < MINIMO) return { error: `La clave necesita al menos ${MINIMO} caracteres.` };
  if (clave !== claveDe(d, 'repetida')) return { error: 'Las dos claves no son iguales.' };
  const s = await clienteDeSesion();
  /* El enlace se usa recién acá, al guardar: abrirlo o que WhatsApp arme la vista previa no lo gasta */
  if (token) {
    const { error } = await s.auth.verifyOtp({ token_hash: token, type: tipo });
    if (error) return { error: 'El enlace venció o ya se usó. Pedí uno nuevo.' };
  }
  const { error } = await s.auth.updateUser({ password: clave });
  if (error) return { error: error.code === 'same_password' ? 'Esa es la clave que ya tenías: elegí otra.' : error.code === 'weak_password' ? 'Esa clave es muy fácil de adivinar: elegí otra.' : 'El enlace venció o ya se usó. Pedí uno nuevo.' };
  await s.auth.signOut({ scope: 'others' }); // si alguien había entrado con la clave anterior, queda afuera
  const { data } = await s.rpc('mi_sesion');
  redirect(data ? ESPACIO[(data as Sesion).rol] : '/');
}
