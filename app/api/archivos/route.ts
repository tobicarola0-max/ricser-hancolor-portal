/* Primer paso para subir un archivo: se anota qué es y quién lo sube, y se devuelve un enlace firmado.
   El archivo va directo del navegador a Supabase Storage con ese enlace: no pasa por Vercel (que corta en 4,5 MB). */
import { BUCKET, LIMITE_MB } from '@/servidor/config';
import { explicarError } from '@/servidor/acciones';
import { conSesion, responder } from '@/servidor/respuesta';
import { clienteServidor } from '@/servidor/supabase';

const FORMATOS: Record<string, [tipo: string, extension: string]> = {
  'image/jpeg': ['foto', 'jpg'], 'image/png': ['foto', 'png'], 'image/webp': ['foto', 'webp'], 'image/heic': ['foto', 'heic'], 'image/heif': ['foto', 'heif'], 'image/gif': ['foto', 'gif'],
  'video/mp4': ['video', 'mp4'], 'video/quicktime': ['video', 'mov'], 'video/webm': ['video', 'webm'], 'video/3gpp': ['video', '3gp'], 'application/pdf': ['pdf', 'pdf'],
};

export const POST = (req: Request) => conSesion(req, ['coordinacion', 'tecnico', 'cliente'], async (sesion, { nombre, mime, tamano }) => {
  const formato = FORMATOS[String(mime)], bytes = Number(tamano);
  if (!formato) return responder({ error: 'Ese formato no se admite: subí una foto, un video o un PDF.' }, 415);
  if (!(bytes > 0)) return responder({ error: 'El archivo está vacío.' }, 400);
  if (bytes > LIMITE_MB * 1048576) return responder({ error: `El archivo supera los ${LIMITE_MB} MB.` }, 413);
  const base = clienteServidor();
  const { data, error } = await base.rpc('pedir_subida', { p_actor: sesion.id, p_nombre: String(nombre ?? 'archivo'), p_tipo: formato[0], p_mime: mime, p_tamano: bytes, p_extension: formato[1] });
  if (error) return responder({ error: explicarError(error) }, 422);
  const { data: firmado, error: e } = await base.storage.from(BUCKET).createSignedUploadUrl(data.ruta);
  if (e) throw e;
  return responder({ subida: data.id, url: firmado.signedUrl });
});
