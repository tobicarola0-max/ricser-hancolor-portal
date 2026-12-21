/* Dos formas de hablar con Supabase:
   · clienteDeSesion(): con la sesión de la persona. Lo que lea pasa por RLS: la base decide qué le muestra.
   · clienteServidor(): con la clave del servidor. Solo para lo que el servidor hace en su nombre después de revisar permisos.
   El navegador nunca habla con la base ni ve el token: la sesión vive en cookies httpOnly. */
import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { CLAVE_PUBLICA, CLAVE_SERVIDOR, COOKIES, SUPABASE_URL } from './config';

export async function clienteDeSesion() {
  const galletas = await cookies();
  return createServerClient(SUPABASE_URL, CLAVE_PUBLICA, {
    cookieOptions: COOKIES,
    cookies: {
      getAll: () => galletas.getAll(),
      setAll: lista => { try { lista.forEach(({ name, value, options }) => galletas.set(name, value, options)); } catch { /* al dibujar una página no se pueden escribir cookies: la sesión ya la renovó proxy.ts */ } },
    },
  });
}

export const clienteServidor = () => createClient(SUPABASE_URL, CLAVE_SERVIDOR, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
