/* Puente con Claude para la sección "Datos y Claude" de Coordinación. La clave de la API nunca llega al navegador.
   Los datos ya vienen sin nombres de clientes, contactos, direcciones ni importes (los quita el portal, en paraClaude) y acá se
   controla que no pase ningún mail. Es opcional: sin ANTHROPIC_API_KEY, la sección avisa que falta configurarla. */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { registrar } from '@/servidor/acciones';
import { conSesion, permitido, responder } from '@/servidor/respuesta';

export const maxDuration = 180;

const MODELO = 'claude-opus-5-5';
const PRECIO = { entrada: 4, salida: 20 }; // USD por millón de tokens de ese modelo, para mostrar el costo aproximado
const MAX_BYTES = 400_000;
const MAX_POR_HORA = 30;

const Respuesta = z.object({
  resumen: z.string().describe('Dos o tres frases con lo más importante'),
  hallazgos: z.array(z.object({
    tipo: z.enum(['nombre-distinto', 'falta-dato', 'contradiccion', 'posible-duplicado', 'clasificacion', 'patron']),
    importancia: z.enum(['alta', 'media', 'baja']),
    titulo: z.string().describe('Hasta ocho palabras'),
    detalle: z.string().describe('Qué muestran los datos, en una o dos frases'),
    sugerencia: z.string().describe('Una acción concreta para hacer en el portal o consultar con HanColor'),
    casos: z.array(z.string()).describe('Números de caso que lo muestran, escritos igual que en los datos'),
    equipos: z.array(z.string()).describe('Códigos de equipo (E01, E02…) que lo muestran'),
  })),
});

const SISTEMA = `Sos analista del área de servicio técnico de Ricser, una empresa argentina que importa impresoras y plotters HanColor. Tus hallazgos los leen los coordinadores, que corrigen el portal y hablan con la fábrica.

Los datos vienen anonimizados: los clientes son C01, C02…, los equipos son E01, E02…, y en los textos los nombres, teléfonos, direcciones e importes se reemplazaron por marcas como [cliente] o [lugar]. No intentes identificar a nadie.

Cómo trabajar:
- Usá solo los datos que recibís. Si algo es una sospecha, decilo así en el detalle.
- Cada hallazgo cita los números de caso o los códigos de equipo que lo muestran, escritos exactamente como aparecen.
- Ordená de mayor a menor importancia, con un máximo de 12 hallazgos. Si hay menos cosas útiles, poné menos.
- Escribí en español rioplatense con voseo, en frases cortas, sin tecnicismos de datos.
- La sugerencia es algo que un coordinador puede hacer hoy.`;

const TAREAS: Record<string, string> = {
  datos: `Revisá la calidad de los datos y encontrá lo que haría que un informe o un aviso salga mal:
- la misma pieza o la misma falla escrita de formas distintas (proponé el nombre a usar),
- descripciones que contradicen los campos: un servicio "Preventivo" que en realidad describe una falla, una pieza que no coincide con lo que cuenta el cliente, una urgencia que no corresponde,
- casos que parecen el mismo: mismo equipo y misma falla con pocos días de diferencia,
- datos importantes que faltan ("FALTA" significa que el campo está vacío).`,
  fallas: `Buscá patrones en las fallas que ayuden a prevenirlas o a hablar con HanColor:
- piezas que se repiten en el mismo modelo o en el mismo lote,
- equipos que vuelven a fallar poco después de un cambio,
- garantías rechazadas por el mismo motivo,
- equipos que concentran casos.
En la sugerencia, proponé qué preguntarle a HanColor o qué revisar en la próxima visita.`,
};

const NOMBRE: Record<string, string> = { datos: 'Revisar los datos', fallas: 'Buscar patrones en las fallas' };
const lista = () => !!process.env.ANTHROPIC_API_KEY?.trim();

export const GET = (req: Request) => conSesion(req, ['coordinacion'], async () => responder({ estado: lista() ? 'listo' : 'sin-clave' }));

export const POST = (req: Request) => conSesion(req, ['coordinacion'], async (sesion, { tarea, datos }) => {
  if (!lista()) return responder({ error: 'Claude todavía no está configurado en el servidor.' }, 503);
  const d = (datos ?? {}) as { casos?: unknown; equipos?: unknown }, cual = String(tarea ?? '');
  if (!Object.hasOwn(TAREAS, cual) || !Array.isArray(d.casos) || !Array.isArray(d.equipos)) return responder({ error: 'El pedido llegó incompleto.' }, 400);
  const texto = JSON.stringify({ equipos: d.equipos, casos: d.casos });
  if (Buffer.byteLength(texto) > MAX_BYTES) return responder({ error: 'Son demasiados datos para una sola consulta.' }, 413);
  if (/[\w.+-]+@[\w-]+\.\w/.test(texto)) return responder({ error: 'El resumen todavía tiene mails de clientes: no se envió.' }, 400);
  if (!(await permitido('claude', MAX_POR_HORA, 3600))) return responder({ error: 'Se hicieron muchas consultas seguidas: probá de nuevo en un rato.' }, 429);
  try {
    const r = await new Anthropic().beta.messages.parse({
      model: MODELO,
      max_tokens: 16000,
      /* Si los filtros de seguridad frenan el pedido, la API lo reintenta sola en otro modelo */
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'high', format: betaZodOutputFormat(Respuesta) },
      system: SISTEMA,
      messages: [{ role: 'user', content: `${TAREAS[cual]}\n\n<datos>\n${texto}\n</datos>` }],
    });
    if (r.stop_reason === 'refusal') return responder({ error: 'Claude no respondió este pedido. Probá con la otra consulta.' }, 502);
    if (r.stop_reason === 'max_tokens' || !r.parsed_output) return responder({ error: 'La respuesta llegó incompleta: probá de nuevo.' }, 502);
    const u = r.usage, costo = (u.input_tokens * PRECIO.entrada + u.output_tokens * PRECIO.salida) / 1e6;
    await registrar(sesion, 'Consultó a Claude', `${NOMBRE[cual]} · ${r.parsed_output.hallazgos.length} sugerencias`);
    return responder({ ...r.parsed_output, uso: { modelo: r.model, entrada: u.input_tokens, salida: u.output_tokens, costo: Math.round(costo * 1000) / 1000 } });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return responder({ error: 'La clave de la API de Claude no funciona: revisala en Vercel.' }, 502);
    if (e instanceof Anthropic.RateLimitError) return responder({ error: 'Claude está recibiendo muchos pedidos: probá de nuevo en un minuto.' }, 429);
    if (e instanceof Anthropic.APIConnectionError) return responder({ error: 'No se pudo conectar con Claude: probá de nuevo.' }, 504);
    if (e instanceof Anthropic.APIError) { console.error('[claude]', e.status, e.message); return responder({ error: e.status === 400 && /credit/i.test(e.message) ? 'La cuenta de la API no tiene saldo.' : 'Claude no pudo responder: probá de nuevo en un rato.' }, 502); }
    throw e;
  }
});
