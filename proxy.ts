/* Se ejecuta antes de cada página (lo que Next llamaba "middleware"; desde la versión 16 el archivo se llama proxy.ts).
   1. Renueva la sesión. 2. Manda a cada persona a su espacio y no la deja entrar a otro. 3. Pone la política de seguridad.
   Es la primera barrera: las páginas, la API y la base vuelven a controlar por su cuenta. */
import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { CLAVE_PUBLICA, COOKIES, ESPACIO, faltantes, SUPABASE_URL } from './servidor/config';

const DUENO = Object.fromEntries(Object.entries(ESPACIO).map(([rol, ruta]) => [ruta, rol]));

function politica(nonce: string) {
  const desarrollo = process.env.NODE_ENV === 'development', archivos = SUPABASE_URL ? new URL(SUPABASE_URL).origin : '';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${desarrollo ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",                                     // las barras y columnas de los informes llevan su medida en la etiqueta
    `img-src 'self' blob: data: ${archivos}`, `media-src 'self' blob: ${archivos}`, `frame-src 'self' blob: ${archivos}`,
    `connect-src 'self' ${archivos}${desarrollo ? ' ws:' : ''}`,            // los archivos se suben directo a Supabase
    "font-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; ');
}

export async function proxy(request: NextRequest) {
  const ruta = request.nextUrl.pathname, nonce = btoa(crypto.randomUUID()), csp = politica(nonce);
  const galletas: { name: string; value: string; options: CookieOptions }[] = [];
  let extra: Record<string, string> = {}, destino: string | null = null;

  if (!faltantes().length) {
    const supabase = createServerClient(SUPABASE_URL, CLAVE_PUBLICA, {
      cookieOptions: COOKIES,
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (lista, cabeceras) => { lista.forEach(c => { request.cookies.set(c.name, c.value); galletas.push(c); }); extra = { ...extra, ...cabeceras }; },
      },
    });
    const { data } = await supabase.auth.getClaims(); // renueva el token si venció y verifica la firma
    const espacio = '/' + ruta.split('/')[1], dueno = DUENO[espacio];
    if (dueno || ruta === '/') {
      /* El rol sale de la base, no del token: si el Administrador desactiva una cuenta, deja de entrar en el momento */
      const { data: sesion } = data?.claims ? await supabase.rpc('mi_sesion') : { data: null };
      const rol = sesion?.rol as keyof typeof ESPACIO | undefined;
      if (dueno && !rol) destino = `/?volver=${encodeURIComponent(ruta + request.nextUrl.search)}`;
      else if (rol && rol !== dueno) destino = ESPACIO[rol];
    }
  }

  const cabeceras = new Headers(request.headers);
  cabeceras.set('x-nonce', nonce);
  cabeceras.set('content-security-policy', csp);
  const respuesta = destino ? NextResponse.redirect(new URL(destino, request.url)) : NextResponse.next({ request: { headers: cabeceras } });
  galletas.forEach(({ name, value, options }) => respuesta.cookies.set(name, value, options));
  Object.entries(extra).forEach(([k, v]) => respuesta.headers.set(k, v));
  respuesta.headers.set('content-security-policy', csp);
  return respuesta;
}

/* Todo menos los archivos fijos */
export const config = { matcher: ['/((?!_next/static|_next/image|assets/|icon.svg|robots.txt).*)'] };
