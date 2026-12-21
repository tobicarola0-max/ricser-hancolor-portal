/* Variables de entorno. Supabase está cambiando los nombres de sus claves: la integración de Vercel ya crea las nuevas
   (PUBLISHABLE y SECRET) y las anteriores (ANON y SERVICE_ROLE) se dan de baja a principios de 2027. Sirve cualquiera. */
const env = (...nombres: string[]) => nombres.map(n => process.env[n]?.trim()).find(Boolean) ?? '';

export const SUPABASE_URL = env('NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_URL').replace(/\/+$/, '');
export const CLAVE_PUBLICA = env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_ANON_KEY');
export const CLAVE_SERVIDOR = env('SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY');

/* Qué falta para poder arrancar (se muestra en la pantalla de ingreso, sin valores) */
export const faltantes = () => [
  !SUPABASE_URL && 'NEXT_PUBLIC_SUPABASE_URL',
  !CLAVE_PUBLICA && 'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  !CLAVE_SERVIDOR && 'SUPABASE_SERVICE_ROLE_KEY',
].filter(Boolean) as string[];

/* Dirección pública del portal, para los enlaces de los mails y de WhatsApp */
export const sitio = (origen?: string) => {
  const fijo = env('NEXT_PUBLIC_SITE_URL');
  if (fijo) return fijo.replace(/\/+$/, '');
  const vercel = env('VERCEL_PROJECT_PRODUCTION_URL');
  if (vercel && process.env.VERCEL_ENV === 'production') return `https://${vercel}`;
  return origen ?? 'http://localhost:3000';
};

export const BUCKET = 'evidencia';
export const LIMITE_MB = 50; // máximo por archivo en el plan gratuito de Supabase (ver 20261217120600_archivos.sql)

/* Cada rol tiene un solo espacio */
export const ESPACIO = { admin_general: '/admin', coordinacion: '/coordinacion', tecnico: '/tecnicos', fabrica: '/fabrica', cliente: '/clientes' } as const;

/* La sesión va en cookies que el código de la página no puede leer (httpOnly) */
export const COOKIES = { path: '/', sameSite: 'lax' as const, httpOnly: true, secure: process.env.NODE_ENV === 'production' && !SUPABASE_URL.startsWith('http://') };
