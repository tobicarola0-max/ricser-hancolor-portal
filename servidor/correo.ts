/* Mail a HanColor: el único que manda el portal. A los clientes se les escribe por WhatsApp.
   Sin RESEND_API_KEY no falla: lo escribe en el registro del servidor y queda marcado como "simulado". */
import 'server-only';
import { sitio } from './config';
import type { Fila } from './traductor';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export async function enviarMail(w: Fila): Promise<{ estado: 'enviado' | 'simulado' | 'error'; error: string }> {
  const para = String(w.recipient ?? '').split(',').map(x => x.trim()).filter(x => /^\S+@\S+\.\w+$/.test(x));
  if (!para.length) return { estado: 'error', error: 'No hay ninguna cuenta activa de HanColor con mail.' };
  const enlace = w.case_number ? `${sitio()}/fabrica/caso/${w.case_number}` : `${sitio()}/fabrica`;
  const clave = process.env.RESEND_API_KEY?.trim();
  if (!clave) {
    console.info(`[correo simulado] Para: ${para.join(', ')} · Asunto: ${w.subject}\n${w.body}\n${enlace}`);
    return { estado: 'simulado', error: '' };
  }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json', 'Idempotency-Key': String(w.id) }, // si se reintenta, no llega dos veces
      body: JSON.stringify({
        from: process.env.EMAIL_FROM?.trim() || 'Ricser Servicio Técnico <onboarding@resend.dev>', to: para, subject: w.subject, text: `${w.body}\n\n${enlace}`,
        html: `<div style="font:15px/1.5 Arial,sans-serif;color:#12151b;max-width:560px"><p style="background:#000f16;color:#fff;padding:14px 18px;margin:0 0 18px"><b>Ricser</b> · Servicio Técnico</p>${String(w.body).split('\n').filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')}<p><a href="${esc(enlace)}" style="display:inline-block;background:#50bab7;color:#000f16;padding:11px 18px;text-decoration:none;font-weight:bold">Abrir el caso</a></p></div>`,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (r.ok) return { estado: 'enviado', error: '' };
    const detalle = await r.json().catch(() => ({})) as { message?: string };
    console.error('[correo] Resend respondió', r.status, detalle.message);
    return { estado: 'error', error: `Resend respondió ${r.status}${detalle.message ? `: ${detalle.message}` : ''}` };
  } catch (e) {
    console.error('[correo]', (e as Error).message);
    return { estado: 'error', error: 'No se pudo conectar con el servicio de correo.' };
  }
}
