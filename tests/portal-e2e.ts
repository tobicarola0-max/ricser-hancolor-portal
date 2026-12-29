/* Pruebas de punta a punta en Chrome real, con el portal compilado y una base Postgres de verdad.
   Cada comprobación importante se mira en la base, no en la pantalla.
   SHOTS (opcional): carpeta para guardar capturas. SOLO (opcional): corre solo las partes cuyo nombre contiene ese texto (varios, separados por |). */
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import writeXlsx from 'write-excel-file/node';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CLAVE, levantar, type Entorno } from './local/entorno.ts';
import { U } from '../portal/util.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SHOTS = process.env.SHOTS, SOLO = process.env.SOLO?.toLowerCase().split('|'), corre = (nombre: string) => !SOLO || SOLO.some(x => nombre.toLowerCase().includes(x));
let pass = 0, fail = 0;
const ok = (cond: unknown, que: string, extra?: unknown) => { if (cond) pass++; else { fail++; console.log('  FALLA', que, extra === undefined ? '' : JSON.stringify(extra)?.slice(0, 600)); } };
const parte = (t: string) => console.log(`== ${t}`);
let e!: Entorno, b!: Browser;

const fila = async (sql: string, a: any[] = []) => (await e.db.query<any>(sql, a)).rows[0];
const filas = async (sql: string, a: any[] = []) => (await e.db.query<any>(sql, a)).rows;
/* Espera a que algo se cumpla: lo que se guarda viaja por la red */
async function hasta<T>(f: () => Promise<T> | T, ms = 6000): Promise<T> { const fin = Date.now() + ms; for (;;) { const r = await f(); if (r || Date.now() > fin) return r; await new Promise(x => setTimeout(x, 60)); } }
const quieta = async (p: Page) => { await p.waitForFunction(() => !document.querySelector('[aria-busy="true"], #subida')).catch(() => null); await p.waitForTimeout(60); };
const foto = async (p: Page, n: string, entera = false) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, `${n}.png`), fullPage: entera }); };
const texto = (p: Page) => p.locator('#vista').innerText();
const errorEn = async (p: Page, donde: string) => { await hasta(async () => (await p.locator(`${donde} [data-error]`).first().innerText()).length > 0, 4000); return p.locator(`${donde} [data-error]`).first().innerText(); };
/* Lo elegido y todavía sin subir: qué dice la pantalla y el ancho real de cada miniatura (0 si no se dibujó) */
const previa = async (p: Page, clave: string) => {
  const zona = p.locator(`#arch-${clave}`), fotos = zona.locator('img');
  await hasta(async () => await fotos.count() > 0 && fotos.evaluateAll(l => l.every(x => (x as HTMLImageElement).naturalWidth > 0)), 4000);
  return { dice: await zona.innerText(), anchos: await fotos.evaluateAll(l => l.map(x => (x as HTMLImageElement).naturalWidth)) };
};
/* Cuántos archivos empezó a subir la página desde que se la mira */
const contarSubidas = (p: Page) => { const s: string[] = []; p.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/api/archivos')) s.push(r.url()); }); return s; };
const enDias = (d: number, h = '10:00') => `${U.iso(new Date(Date.now() + d * 864e5)).slice(0, 10)}T${h}`;

const elegir = async (p: Page, s: string, t: string) => { const v = await p.locator(s).first().evaluate((x, t) => [...(x as HTMLSelectElement).options].find(o => o.text.includes(t))?.value, t); await p.locator(s).first().selectOption(v ?? `no hay "${t}"`); };

type Ventana = { p: Page; ctx: BrowserContext; errores: string[] };
async function abrir(ruta = '/', w = 1440, h = 900): Promise<Ventana> {
  const movil = w < 800, ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: movil, isMobile: movil, timezoneId: 'America/Argentina/Buenos_Aires' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: e.url });
  await ctx.route(/^https:\/\/(api\.)?wa\.me\//, r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<p>WhatsApp (simulado en la prueba)</p>' }));
  ctx.setDefaultTimeout(8000);
  const p = await ctx.newPage(), errores: string[] = [];
  p.on('pageerror', x => errores.push(x.message));
  p.on('console', m => { if (m.type() === 'error' && !/status of (4\d\d|5\d\d)/.test(m.text())) errores.push(m.text()); });
  await p.goto(e.url + ruta);
  return { p, ctx, errores };
}
const ingresar = async (p: Page, usuario: string, clave = CLAVE) => {
  await p.fill('input[name="correo"]', usuario.includes('@') ? usuario : e.correo(usuario));
  await p.fill('input[name="clave"]', clave);
  await p.click('.entrada-ingreso button.btn-p');
};
async function entrar(usuario: string, ruta = '/', w?: number, h?: number): Promise<Ventana> {
  await e.db.query('delete from rate_limits'); // acá entran decenas de veces por minuto: el freno de intentos se prueba aparte
  const v = await abrir(ruta, w, h);
  await ingresar(v.p, usuario);
  await v.p.waitForSelector('.salir');
  return v;
}
/* Cambia de pantalla como si se tocara un enlace */
const ir = async (p: Page, ruta: string) => { await p.evaluate(r => { const a = Object.assign(document.createElement('a'), { href: r }); document.getElementById('vista')!.append(a); a.click(); }, ruta); await p.waitForFunction(r => location.pathname + location.search === r, ruta); await p.waitForTimeout(80); };
const popup = async (ctx: BrowserContext, hacer: () => Promise<unknown>) => { const [n] = await Promise.all([ctx.waitForEvent('page'), hacer()]); await n.waitForLoadState().catch(() => null); const url = n.url(); return { url, n }; };
const pedir = (p: Page, ruta: string, cuerpo?: unknown) => p.evaluate(async ([r, c]) => { const x = await fetch(r as string, c ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c) } : undefined); return { estado: x.status, j: await x.json().catch(() => null) }; }, [ruta, cuerpo] as const);

/* Claude de mentira: responde con el formato de la API y guarda lo que le mandaron */
const claude = { pedidos: [] as any[], url: '', servidor: createServer(async (q, r) => {
  let t = ''; for await (const x of q) t += x;
  const c = JSON.parse(t); claude.pedidos.push({ c, clave: q.headers['x-api-key'], portador: q.headers.authorization, beta: q.headers['anthropic-beta'] });
  const caso = c.messages[0].content.match(/CASO-\d{4}-\d{4}/)?.[0] ?? '';
  r.setHeader('content-type', 'application/json');
  r.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: c.model, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 12000, output_tokens: 900 }, content: [{ type: 'text', text: JSON.stringify({ resumen: 'El damper se repite.', hallazgos: [{ tipo: 'patron', importancia: 'alta', titulo: 'Damper en DTF UV', detalle: 'Se pidió varias veces.', sugerencia: 'Preguntale a HanColor por el lote.', casos: [caso], equipos: ['E01'] }] }) }] }));
}) };

/* Un JPG con ubicación adentro (como los del celular) y un video de 6 MB con sus coordenadas */
async function jpgConGps(p: Page): Promise<Buffer> {
  const limpio = Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d')!; for (let i = 0; i < 60; i++) { x.fillStyle = `hsl(${i * 6} 70% 50%)`; x.fillRect((i % 10) * 90, Math.floor(i / 10) * 100, 90, 100); } return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }), 'base64');
  const datos = Buffer.from('Exif\0\0GPS -38.0055,-57.5426 Av. Champagnat 2150'), cab = Buffer.from([0xff, 0xe1, 0, 0]);
  cab.writeUInt16BE(datos.length + 2, 2);
  return Buffer.concat([limpio.subarray(0, 2), cab, datos, limpio.subarray(2)]);
}
const videoConGps = () => { const v = Buffer.alloc(6 * 1048576, 7); Buffer.from('\0\0\0\x18ftypmp42\0\0\0\0mp42isom').copy(v); Buffer.from('©xyz-38.0055-057.5426+010.000/').copy(v, 5_000_000); return v; };
const guardado = async (ruta: string) => { const { data } = await e.servicio.storage.from('evidencia').createSignedUrl(ruta, 60); return Buffer.from(await (await fetch(data!.signedUrl)).arrayBuffer()); };

const PARTES: [string, () => Promise<void>][] = [

['Entrada, ingreso y rutas protegidas', async () => {
  const { p, ctx, errores } = await abrir('/');
  ok(await p.locator('.entrada-seguir h1 svg').count() === 1 && (await p.locator('.entrada-seguir h1').innerText()).toLowerCase().includes('seguí tu pedido'), 'seguimiento con el camión a la vista');
  ok(await p.locator('.entrada-ingreso input[name="clave"]').isVisible(), 'y el ingreso en la misma pantalla');
  ok(!/demo|prototipo|ver como|cambiar vista/i.test(await p.locator('body').innerText()), 'sin modo demostración ni selector de roles');
  for (const r of ['/coordinacion', '/admin/usuarios', '/tecnicos', '/fabrica', '/clientes/pedidos']) { await p.goto(e.url + r); ok(new URL(p.url()).pathname === '/' && p.url().includes(encodeURIComponent(r)), `sin ingresar, ${r} vuelve a la entrada`, p.url()); }
  await ingresar(p, 'matias', 'no-es-la-clave');
  ok((await hasta(() => p.locator('.entrada-ingreso .error').innerText())).includes('no coinciden'), 'clave equivocada: lo dice sin dar pistas');
  ok(await p.locator('input[name="correo"]').inputValue() === e.correo('matias'), 'y no borra el mail');
  await p.goto(e.url + '/coordinacion/clientes');
  await ingresar(p, 'matias', ` ${CLAVE}  `); // copiada de un archivo o de WhatsApp, con espacios en las puntas
  await p.waitForSelector('.salir');
  ok(new URL(p.url()).pathname === '/coordinacion/clientes', 'entra aunque la clave venga con espacios y vuelve a donde quería ir', p.url());
  const galletas = (await ctx.cookies()).filter(c => c.name.startsWith('sb-'));
  ok(galletas.length > 0 && galletas.every(c => c.httpOnly && c.sameSite === 'Lax'), 'la sesión va en cookies que la página no puede leer', galletas.map(c => [c.name, c.httpOnly]));
  ok(await p.evaluate(() => !document.cookie.includes('sb-') && !JSON.stringify([{ ...localStorage }, { ...sessionStorage }]).includes('eyJ')), 'ningún token al alcance del navegador');
  await p.reload(); await p.waitForSelector('.salir');
  ok(new URL(p.url()).pathname === '/coordinacion/clientes', 'la sesión sigue después de recargar');
  for (const r of ['/admin', '/tecnicos', '/fabrica', '/clientes', '/']) { await p.goto(e.url + r); ok(new URL(p.url()).pathname === '/coordinacion', `Coordinación en ${r} vuelve a su espacio`, p.url()); }
  await p.waitForSelector('.salir'); await p.click('.salir');
  await p.waitForURL(u => u.pathname === '/');
  await p.goto(e.url + '/coordinacion');
  ok(new URL(p.url()).pathname === '/', 'al salir se cierra la sesión');
  ok((await ctx.cookies()).filter(c => c.name.startsWith('sb-') && c.value).length === 0, 'y se borran las cookies');
  for (const [u, r] of [['cristian', '/tecnicos'], ['hancolor', '/fabrica'], ['paula', '/clientes'], ['alan', '/admin'], ['edgar', '/admin'], ['carolina', '/admin']]) {
    const v = await entrar(u, '/');
    ok(new URL(v.p.url()).pathname === r, `${u} entra directo a ${r}`);
    for (const otra of ['/coordinacion', '/admin', '/tecnicos', '/fabrica', '/clientes'].filter(x => x !== r)) { await v.p.goto(e.url + otra); ok(new URL(v.p.url()).pathname === r, `${u} no entra a ${otra}`, v.p.url()); }
    ok(!v.errores.length, `${u}: sin errores`, v.errores);
    await v.ctx.close();
  }
  for (let i = 0; i < 9; i++) { await ingresar(p, 'rocio', 'mala'); await hasta(async () => (await p.locator('.entrada-ingreso button.btn-p').innerText()) === 'Ingresar'); }
  ok((await p.locator('.entrada-ingreso .error').innerText()).includes('Demasiados intentos'), 'frena a quien prueba claves');
  ok(!errores.length, 'sin errores en la entrada', errores);
  await ctx.close();
}],

['Seguimiento público', async () => {
  const c = await fila(`select number, waybill from cases where status = 'despachado' limit 1`), v = await fila(`select number from cases where type = 'visita' and status = 'asignada' limit 1`);
  const { p, ctx, errores } = await abrir('/');
  await p.fill('#q-pub', c.number); await p.click('.entrada-seguir .btn-p');
  await p.waitForURL(`**/seguimiento/${c.number}`);
  const t = await p.locator('.entrada-res').innerText();
  ok(['Aceptado', 'Despacho', 'Recorrido hasta tu equipo'].every(x => t.includes(x)) && /Etapa\s+[123] de 3/i.test(t), 'tres pasos: aceptado, despacho y recorrido hasta el equipo', t);
  const html = await p.content();
  ok(!/Gráfica|Paula|Javier|Batán|Ruta 88|PS4-25|HanColor rech|fábrica|garantía|aduana|Ezeiza/i.test(html.replace(/Equipos HanColor|exclusivos de HanColor/g, '')), 'la página no trae datos del cliente ni de la fábrica');
  await foto(p, '10-seguimiento');
  await p.goto(`${e.url}/seguimiento/${v.number}`);
  ok(/Programada/.test(await p.locator('.entrada-res').innerText()) && !/\b(Cristian|Hugo|Jonathan|Leonardo|Ian|Marcos|Mariano)\b/.test(await p.locator('.entrada-res').innerText()), 'una visita muestra el estado sin nombrar al técnico');
  await p.goto(`${e.url}/seguimiento/CASO-2026-9999`);
  ok((await p.locator('.entrada-res').innerText()).includes('No encontramos'), 'un número que no existe');
  await p.goto(`${e.url}/seguimiento/${encodeURIComponent('<img src=x onerror=alert(1)>')}`);
  ok(await p.locator('.entrada-res img').count() === 0, 'lo que se escribe no se ejecuta');
  /* El freno cuenta por minuto de reloj: si el minuto cambia en el medio, empieza de nuevo. Por eso se consulta hasta que corte */
  const corta = await p.evaluate(async () => { for (let i = 1; i <= 70; i++) if ((await (await fetch(`/seguimiento/CASO-2026-${String(i).padStart(4, '0')}`)).text()).includes('muchas consultas')) return i; return 0; });
  ok(corta > 20, 'frena a quien prueba números en serie, sin molestar a quien mira unos pocos', corta);
  ok(!errores.length, 'sin errores', errores);
  await ctx.close();
}],

['Cliente: pedidos con foto real', async () => {
  const { p, ctx, errores } = await entrar('javier');
  const t = await texto(p);
  ok(t.includes('Hola, Javier') && !/insumos/i.test(t), 'inicio sin insumos');
  ok(await p.locator('.cli-acciones .pedir li').count() === 3, 'tres pedidos posibles: repuesto, remoto y visita');
  await foto(p, '20-cliente', true);

  await ir(p, '/clientes/nuevo/repuesto');
  ok((await p.locator('select[name="pieza"] option').allInnerTexts()).join() === 'Elegí el repuesto,Damper,Capping,Wiper de limpieza,Filtro de tinta,Cuchilla de corte', 'solo repuestos que cambia el cliente');
  await p.locator('label:has(input[name="equipoId"])').nth(0).click();
  await p.selectOption('select[name="pieza"]', 'Capping');
  await p.click('form[data-form="pedidoCliente"] button.btn-p');
  ok((await errorEn(p, 'form[data-form="pedidoCliente"]')).includes('foto'), 'sin foto no se puede pedir');
  await p.locator('input[data-archivos="cli_repuesto_foto"]').last().setInputFiles({ name: 'IMG_2034 Gráfica.jpg', mimeType: 'image/jpeg', buffer: await jpgConGps(p) });
  const elegida = await previa(p, 'cli_repuesto_foto');
  ok(elegida.anchos.join() === '900' && elegida.dice.includes('1 archivo elegido, todavía sin subir'), 've la foto que eligió antes de mandarla', elegida);
  ok(await p.locator('form[data-form="pedidoCliente"] [data-error]').innerText() === '', 'y el aviso de que falta la foto se va');
  await foto(p, '21-foto-elegida', true);
  await p.click('form[data-form="pedidoCliente"] button.btn-p');
  await p.waitForURL('**/clientes/listo/**');
  const n = p.url().split('/').pop()!, c = await fila('select * from cases where number = $1', [n]), a = await fila('select * from case_attachments where case_number = $1', [n]);
  ok(c.type === 'repuesto' && c.piece === 'Capping' && c.channel === 'portal' && c.status === 'nuevo' && c.importance >= 2, 'el pedido queda en la base con su número', [c.type, c.piece, c.channel, c.importance]);
  ok(a && a.kind === 'foto' && a.visible_to_client && !a.visible_to_factory && Number(a.size_bytes) > 1000 && !/Gr[aá]fica|IMG/.test(a.storage_path), 'con la foto en Storage y una ruta sin nombres', a);
  const bytes = await guardado(a.storage_path);
  ok(bytes[0] === 0xff && bytes[1] === 0xd8 && !bytes.includes('GPS') && !bytes.includes('Champagnat'), 'la foto se guarda sin la ubicación');
  ok(await hasta(async () => (await p.locator('.listo').innerText()).includes(n)), 'y le dice el número');
  await p.reload(); await p.waitForSelector('.salir');
  await ir(p, `/clientes/pedidos/${n}`);
  ok(await hasta(() => p.evaluate(() => { const i = document.querySelector<HTMLImageElement>('.adjuntos img'); return !!i && i.naturalWidth > 0; })), 'al volver a entrar, la foto se ve');
  ok(await p.locator('[data-accion="quitarArchivo"]').count() === 0 && !/eliminar|borrar/i.test(await texto(p)), 'nada permite borrar');

  await p.fill('form[data-form="mensajeCliente"] textarea', '¿Llega esta semana? <b>urgente</b>');
  await p.click('form[data-form="mensajeCliente"] button.btn-p');
  const m = await hasta(() => fila(`select * from case_messages where case_number = $1 and channel = 'cliente'`, [n]));
  ok(m && m.author_name === 'Javier Ortiz' && m.author_role === 'Cliente' && m.body.includes('<b>'), 'el mensaje queda firmado', m);
  ok(await hasta(async () => (await p.locator('.hilo').innerText()).includes('<b>urgente</b>')), 'y se muestra como texto');
  await p.locator(`input[data-archivos="ped_${n}"]`).last().setInputFiles({ name: 'video.mp4', mimeType: 'video/mp4', buffer: videoConGps() });
  await p.click('form[data-form="subirCliente"] button.btn:not([type])');
  const vi = await hasta(() => fila(`select * from case_attachments where case_number = $1 and kind = 'video'`, [n]), 15000);
  ok(vi && Number(vi.size_bytes) === 6 * 1048576, 'un video de 6 MB sube directo (Vercel corta en 4,5)', vi && vi.size_bytes);
  const vb = await guardado(vi.storage_path);
  ok(vb.length === 6 * 1048576 && vb.includes('+00.0000') === false && !vb.includes('-38.0055') && vb.includes('-00.0000-000.0000'), 'y sin sus coordenadas');
  ok(!e.sb.pedidos.some(x => x.startsWith('PUT') && x.includes('anon') === false && x.includes('/storage/') && !x.includes('upload/sign')), 'solo con enlaces firmados');

  await ir(p, '/clientes/nuevo/remoto');
  ok(await p.locator('input[name="subtipo"]').count() === 4, 'soporte remoto con sus opciones de siempre');
  await p.locator('label:has(input[name="equipoId"])').nth(0).click(); await p.locator('label:has(input[name="subtipo"])').nth(1).click();
  await p.click('form[data-form="pedidoCliente"] button.btn-p');
  ok((await errorEn(p, 'form[data-form="pedidoCliente"]')).includes('horario'), 'pide los horarios cómodos');
  await p.locator('label:has(input[name="franjas"])').nth(0).click(); await p.fill('textarea[name="descripcion"]', 'Calibrar después de mudar la máquina');
  await p.click('form[data-form="pedidoCliente"] button.btn-p');
  await p.waitForURL('**/clientes/listo/**');
  const r = await fila('select * from cases where number = $1', [p.url().split('/').pop()]);
  ok(r.type === 'remoto' && r.contact_schedule.franjas[0] === 'manana' && r.description.startsWith('Calibrar'), 'remoto con horarios y motivo', r.contact_schedule);

  await ir(p, '/clientes/nuevo/visita');
  ok(await p.locator('input[name="equipoId"]').count() === 0 && await p.locator('input[name="estadoEquipo"]').count() === 2, 'visita sin listado de equipos: preventivo o falla');
  await p.locator('label:has(input[value="con-fallas"])').click();
  await p.locator('input[data-archivos="cli_visita"]').last().setInputFiles({ name: 'mesa.jpg', mimeType: 'image/jpeg', buffer: await jpgConGps(p) });
  const subidas = contarSubidas(p);
  await p.click('form[data-form="pedidoCliente"] button.btn-p');
  ok((await errorEn(p, 'form[data-form="pedidoCliente"]')).includes('Contanos qué está pasando') && !subidas.length, 'si falta un dato lo dice antes de subir la foto', subidas.length);
  await p.fill('textarea[name="descripcion"]', 'La mesa vibra');
  await p.click('form[data-form="pedidoCliente"] button.btn-p');
  await p.waitForURL('**/clientes/listo/**');
  const vis = p.url().split('/').pop();
  ok((await fila('select equipment_id from cases where number = $1', [vis])).equipment_id === null, 'queda para que Coordinación defina el equipo');
  ok(subidas.length === 1 && (await fila('select count(*)::int n from case_attachments where case_number = $1', [vis])).n === 1, 'y la foto sube una sola vez, con el pedido completo', subidas.length);

  await ir(p, '/clientes/facturacion');
  const f = await texto(p);
  ok(f.includes('Gráfica Del Plata S.A.') && f.includes('DP Textil S.R.L.') && f.includes('Paula Medina') && (f.match(/Con acceso/g) ?? []).length === 2 && f.includes('Sin acceso'), 'doble facturación y los usuarios de la empresa');
  await ir(p, '/clientes/equipos');
  ok(await p.locator('.equipos li').count() === 3, 'sus tres equipos');

  const ajeno = await fila(`select c.number, a.id from cases c left join case_attachments a on a.case_number = c.number join clients k on k.id = c.client_id where k.name = 'Estampados Litoral' and a.id is not null limit 1`);
  await ir(p, `/clientes/pedidos/${ajeno.number}`);
  ok((await texto(p)).includes('No encontramos ese pedido'), 'el pedido de otra empresa no existe para él');
  ok(!errores.length, 'sin errores', errores);
  await ctx.close();
}],

['La API no se deja', async () => {
  const { p, ctx } = await entrar('paula'), ajeno = await fila(`select c.number, a.id from cases c join case_attachments a on a.case_number = c.number join clients k on k.id = c.client_id where k.name = 'Estampados Litoral' limit 1`), propio = await fila(`select number, equipment_id from cases where client_id = (select client_id from profiles where full_name = 'Paula Medina') and status = 'nuevo' limit 1`);
  const accion = (a: string, args: unknown[]) => pedir(p, '/api/accion', { accion: a, args });
  ok((await accion('mensaje', [ajeno.number, 'cliente', 'hola', null])).estado === 404, 'mensaje en un caso ajeno');
  ok((await accion('mensaje', [propio.number, 'interno', 'quiero dejar una nota interna', null])).estado === 200 && (await fila(`select channel from case_messages where body like 'quiero dejar%'`)).channel === 'cliente', 'no puede escribir notas internas: va como mensaje');
  for (const [a, args] of [['cerrar', [propio.number, 'listo', null]], ['guardarCostos', [propio.number, 0, 0, null]], ['clasificar', ['x', 'prioridad', null]], ['derivar', [propio.number, {}, null]], ['importar', [[], null]], ['responderFabrica', [propio.number, 'aprobada', 'ok', null]], ['reintentarMail', ['x']]] as const) { const r = await accion(a, args as unknown as unknown[]); ok(r.estado === 403, `${a} no es para clientes`, r); }
  for (const a of ['constructor', '__proto__', 'toString', 'db', 'refrescar', 'noExiste']) ok((await accion(a, [])).estado === 404, `la acción "${a}" no existe`);
  const otro = await fila(`select c.id, (select id from client_contacts k where k.client_id = c.id limit 1) as contacto, (select id from equipments q where q.client_id = c.id limit 1) as equipo from clients c where name = 'Estampados Litoral'`);
  const inv = await accion('crearCaso', [{ tipo: 'visita', clienteId: otro.id, contactoId: otro.contacto, equipoId: otro.equipo, estadoEquipo: 'preventivo', canal: 'telefono', coordinadorId: 'x' }, null]);
  ok(inv.estado === 422 && /no es de este cliente/.test(inv.j.error), 'no puede pedir para un equipo ajeno', inv);
  const mio = await accion('crearCaso', [{ tipo: 'visita', clienteId: otro.id, contactoId: otro.contacto, estadoEquipo: 'preventivo', canal: 'telefono' }, null]);
  const cc = await fila('select k.name, c.channel from cases c join clients k on k.id = c.client_id where number = $1', [mio.j.resultado.caso.numero]);
  ok(cc.name === 'Gráfica Del Plata' && cc.channel === 'portal', 'si dice ser de otra empresa, el pedido igual queda en la suya', cc);
  ok((await accion('crearCaso', [{ tipo: 'insumos', items: [{ descripcion: 'x', cantidad: 1 }] }, null])).estado === 422, 'insumos no');
  ok((await accion('crearCaso', [{ tipo: 'repuesto', equipoId: propio.equipment_id, pieza: 'Damper', archivos: [{ subida: crypto.randomUUID() }] }, null])).j.error.includes('no terminó de subirse'), 'una foto inventada no vale');
  ok((await accion('crearCaso', [{ tipo: 'repuesto', equipoId: propio.equipment_id, pieza: 'Damper', archivos: [{ nombre: 'x.jpg', tipo: 'foto', ruta: 'casos/x.jpg' }] }, null])).j.error.includes('foto'), 'ni una ruta escrita a mano');
  ok((await pedir(p, '/api/informes?mes=2026-11')).estado === 403, 'informes: no');
  ok((await pedir(p, '/api/usuarios', { hacer: 'crear', datos: {} })).estado === 403, 'usuarios: no');
  ok((await pedir(p, `/api/datos?caso=${ajeno.number}`)).estado === 403, 'historial: no');
  ok((await pedir(p, '/api/claude', { tarea: 'datos', datos: { casos: [], equipos: [] } })).estado === 403, 'Claude: no');
  ok((await pedir(p, `/api/archivos/${ajeno.id}`)).estado === 404, 'el archivo de otra empresa no se abre');
  ok((await pedir(p, '/api/archivos', { nombre: 'x.exe', mime: 'application/x-msdownload', tamano: 10 })).estado === 415, 'un ejecutable no se sube');
  ok((await pedir(p, '/api/archivos', { nombre: 'x.mp4', mime: 'video/mp4', tamano: 80 * 1048576 })).estado === 413, 'ni 80 MB');
  const todo = JSON.stringify((await pedir(p, '/api/datos?desde=0')).j);
  ok(!/Estampados|"costo":[1-9]|"precio":[1-9]|Nota de|derivó|urgencia alta/.test(todo), 'lo que recibe por la red es solo lo suyo');
  const l = await entrar('matias');
  ok((await pedir(l.p, '/api/informes?mes=2026-11')).estado === 403, 'Coordinación tampoco ve los informes del Administrador');
  ok((await pedir(l.p, '/api/usuarios', { hacer: 'cambiar', id: crypto.randomUUID(), datos: { rol: 'admin_general' } })).estado === 403, 'ni maneja cuentas');
  const sin = await fetch(`${e.url}/api/accion`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  ok(sin.status === 401, 'sin sesión, 401', sin.status);
  const galletas = (await ctx.cookies()).map(c => `${c.name}=${c.value}`).join('; ');
  const fuera = await fetch(`${e.url}/api/accion`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: galletas, origin: 'https://otro-sitio.com', 'sec-fetch-site': 'cross-site' }, body: JSON.stringify({ accion: 'mensaje', args: [] }) });
  ok(fuera.status === 403, 'un pedido armado desde otro sitio, 403', fuera.status);
  const roto = await fetch(`${e.url}/coordinacion`, { headers: { cookie: galletas.replace(/eyJ[\w-]+/g, 'eyJhbGciOiJub25lIn0') }, redirect: 'manual' });
  ok([302, 307].includes(roto.status), 'una cookie tocada no sirve', roto.status);
  const cab = (await fetch(e.url)).headers;
  ok(/script-src 'self' 'nonce-/.test(cab.get('content-security-policy') ?? '') && cab.get('x-frame-options') === 'DENY' && cab.get('x-content-type-options') === 'nosniff' && !cab.get('x-powered-by'), 'cabeceras de seguridad');
  await ctx.close(); await l.ctx.close();
}],

['Coordinación: bandeja, alta y mini CRM', async () => {
  const { p, ctx, errores } = await entrar('matias');
  const bandeja = await p.locator('.atender li, .at-lista li, .band-main li').allInnerTexts();
  ok((await texto(p)).includes('Para atender'), 'bandeja simple', bandeja.length);
  await foto(p, '30-bandeja', true);
  await p.keyboard.press('Control+k');
  await p.fill('#q-global', '555-0118');
  ok(await hasta(async () => (await p.locator('#res-global').innerText()).includes('Javier Ortiz')), 'encuentra por teléfono');
  await p.keyboard.press('Enter');
  ok((await p.locator('#modal select[name="contactoId"] option:checked').innerText()).includes('Javier'), 'preselecciona el contacto');
  await p.locator('#modal select[name="equipoId"]').selectOption({ index: 1 });
  await p.fill('#modal textarea[name="descripcion"]', 'No corta, el tubo no enciende.');
  await p.click('#modal form button.btn-p');
  ok((await errorEn(p, '#modal')).includes('estado'), 'exige el estado del equipo en una visita');
  await p.locator('#modal label:has(input[value="detenido"])').click();
  ok(await p.inputValue('#modal textarea[name="descripcion"]') === 'No corta, el tubo no enciende.', 'no pierde lo escrito');
  const nombres = await p.locator('#modal select[name="tecnico"] option').allTextContents();
  ok(nombres.includes('Ian') && !nombres.some(x => /·\s*$/.test(x)), 'un técnico sin zona figura solo con su nombre', nombres);
  await elegir(p, '#modal select[name="tecnico"]', 'Cristian'); await p.fill('#modal input[name="turno"]', enDias(-1));
  const ultimo = (await fila('select max(number) n from cases')).n;
  await p.click('#modal form button.btn-p');
  ok((await errorEn(p, '#modal')).includes('anterior a hoy') && (await fila('select max(number) n from cases')).n === ultimo, 'no agenda para un día que ya pasó, ni crea el caso a medias');
  await p.fill('#modal input[name="turno"]', enDias(3));
  await p.locator('#modal textarea[name="descripcion"]').press('Control+Enter');
  const c = await hasta(() => fila(`select * from cases where number > $1 and status = 'asignada' order by number desc limit 1`, [ultimo]));
  ok(c && c.urgency === 'alta' && c.channel === 'telefono' && c.importance === 4 && c.scheduled_at, 'crea el caso, lo asigna y calcula la importancia', c && [c.number, c.urgency, c.importance, c.status]);
  ok(Number(c.number.slice(-4)) === Number(ultimo.slice(-4)) + 1, 'con el número siguiente');
  await quieta(p);

  await ir(p, '/coordinacion/clientes');
  const l = await p.locator('#res-clientes tbody tr').allInnerTexts();
  ok(l.length === 2 && l[0].includes('Prioridad') && !l[1].includes('Prioridad'), 'los clientes prioridad primero', l.map(x => x.split('\n')[0]));
  const est = await fila(`select id from clients where name = 'Estampados Litoral'`);
  await ir(p, `/coordinacion/clientes/${est.id}`);
  await p.click('[data-accion="clasificar"][data-v="prioridad"]');
  ok(await hasta(async () => (await fila('select crm_class from clients where id = $1', [est.id])).crm_class === 'prioridad'), 'marca un cliente como prioridad');
  await quieta(p); await p.click('[data-accion="clasificar"][data-v="normal"]');
  ok(await hasta(async () => (await fila('select crm_class from clients where id = $1', [est.id])).crm_class === 'normal'), 'y lo vuelve a normal');
  ok((await fila(`select count(*)::int n from audit_logs where client_id = $1 and action = 'Cambió la clasificación del cliente'`, [est.id])).n === 2, 'cada cambio queda en el historial');

  const g = await fila(`select id from clients where name = 'Gráfica Del Plata'`);
  await ir(p, `/coordinacion/clientes/${g.id}`); await quieta(p);
  ok((await texto(p)).includes('DP Textil S.R.L.') && ((await texto(p)).match(/Principal/g) ?? []).length === 1, 'dos razones sociales y una principal');
  await p.click('[data-accion="hacerPrincipal"]');
  ok(await hasta(async () => (await fila('select legal_name from client_billing_entities where client_id = $1 and is_primary', [g.id])).legal_name === 'DP Textil S.R.L.'), 'cambia la principal');
  await quieta(p); await p.click('[data-accion="hacerPrincipal"]');
  ok(await hasta(async () => (await fila('select legal_name from client_billing_entities where client_id = $1 and is_primary', [g.id])).legal_name === 'Gráfica Del Plata S.A.'), 'y vuelve');
  await quieta(p); await p.click('[data-accion="razonNueva"]');
  await p.fill('#modal input[name="nombre"]', 'Del Plata Norte S.A.S.'); await p.fill('#modal input[name="cuit"]', '30-00000021-0'); await p.click('#modal button.btn-p');
  ok((await errorEn(p, '#modal')).includes('no duplicar el cliente'), 'no deja cargar el CUIT de otro cliente');
  await p.fill('#modal input[name="cuit"]', '30-71555444-9'); await p.locator('#modal input[name="principal"]').check().catch(() => null); await p.click('#modal button.btn-p');
  ok(await hasta(async () => (await fila('select count(*)::int n, count(*) filter (where is_primary)::int p from client_billing_entities where client_id = $1', [g.id])).n === 3), 'suma la tercera razón social');
  ok((await fila('select count(*) filter (where is_primary)::int p from client_billing_entities where client_id = $1', [g.id])).p === 1, 'siempre hay una sola principal');
  ok(!errores.length, 'sin errores', errores);
  await ctx.close();
}],

['Coordinación: WhatsApp, agenda, garantía y cierre', async () => {
  const { p, ctx, errores } = await entrar('matias');
  const g = await fila(`select number from cases where type = 'visita' and status = 'nuevo' and equipment_id is null order by number limit 1`), eq = await fila(`select id from equipments where serial = 'CP25-25-0112'`);
  await ir(p, `/coordinacion/casos/${g.number}`);
  ok((await texto(p)).includes('El cliente no indicó el equipo'), 'avisa que falta el equipo');
  const f = p.locator('form[data-form="asignar"]');
  await elegir(p, 'form[data-form="asignar"] select[name="tecnico"]', 'Cristian'); await f.locator('input[name="turno"]').fill(enDias(4)); await f.locator('button.btn-p').click();
  ok((await errorEn(p, 'form[data-form="asignar"]')).includes('Elegí el equipo'), 'lo pide antes de asignar');
  await p.locator('form[data-form="asignar"] select[name="equipoId"]').selectOption(eq.id); await f.locator('input[name="turno"]').fill(enDias(-1)); await f.locator('button.btn-p').click();
  ok((await errorEn(p, 'form[data-form="asignar"]')).includes('anterior a hoy'), 'no asigna una visita para un día que ya pasó');
  const intacto = await fila('select status, equipment_id, scheduled_at from cases where number = $1', [g.number]);
  ok(intacto.status === 'nuevo' && intacto.equipment_id === null && intacto.scheduled_at === null, 'y el caso queda como estaba', intacto);
  await f.locator('input[name="turno"]').fill(enDias(4)); await f.locator('button.btn-p').click();
  const c = await hasta(async () => { const x = await fila('select * from cases where number = $1', [g.number]); return x.status === 'asignada' ? x : null; });
  ok(c && c.equipment_id === eq.id && c.client_notice, 'asigna y deja pendiente el aviso', c && c.status);
  ok(U.iso(new Date(c.scheduled_at)).slice(0, 16) === enDias(4), 'el turno se guarda en hora argentina', [c.scheduled_at, enDias(4)]);
  await quieta(p);
  await p.locator('[data-accion="whatsapp"]').first().click();
  const wa = await p.inputValue('#wa-texto');
  ok(wa.includes(g.number) && /Estado: Programada/.test(wa) && wa.includes(`${e.url}/seguimiento/${g.number}`), 'mensaje con número, estado y enlace de seguimiento', wa);
  const { url, n } = await popup(ctx, () => p.click('#wa-abrir'));
  await n.close();
  ok(/^https:\/\/(api\.)?wa\.me\/549223/.test(url), 'abre WhatsApp al teléfono del contacto', url.slice(0, 60));
  ok(await hasta(async () => { const x = await fila('select client_notice from cases where number = $1', [g.number]); return x.client_notice === null; }), 'y queda registrado: ya no falta avisar');
  ok((await fila(`select count(*)::int n from communications where audience = 'cliente' and channel <> 'whatsapp'`)).n === 0, 'ningún mail a clientes');

  const r = await fila(`select number from cases where type = 'repuesto' and status = 'nuevo' and piece = 'Capping' order by number desc limit 1`);
  await ir(p, `/coordinacion/casos/${r.number}`); await quieta(p);
  await p.locator('[data-accion="modalDerivar"]').first().click();
  for (const malo of ['Llamar a Javier al 223 555-0118', 'Está en Av. Champagnat 2150', 'Cuesta USD 40', 'Es de Gráfica Del Plata']) { await p.fill('#modal textarea[name="descripcion"]', malo); ok(await p.locator('#privacidad .t-peligro').count() === 1, `detecta: ${malo}`); }
  await p.click('#modal form button.btn-p');
  ok((await errorEn(p, '#modal')).includes('no puede ver'), 'y no lo manda');
  await p.fill('#modal textarea[name="descripcion"]', 'Capping deformado: no sella contra el cabezal.'); await p.click('#modal form button.btn-p');
  const d = await hasta(async () => { const x = await fila('select * from cases where number = $1', [r.number]); return x.status === 'fabrica' ? x : null; });
  ok(d && d.factory_resolution === 'pendiente' && d.coverage === 'garantia', 'texto limpio: queda en HanColor');
  const mail = await hasta(() => fila(`select * from communications where case_number = $1 and channel = 'mail' and status <> 'pendiente'`, [r.number]));
  ok(mail && mail.status === 'simulado' && mail.recipient === e.correo('hancolor') && !/Gráfica|Javier/.test(mail.subject + mail.body), 'sale el mail a HanColor (sin Resend: queda registrado)', mail && [mail.status, mail.recipient]);
  ok(e.registro.join('').includes('[correo simulado]'), 'y se escribe en el registro del servidor');
  ok(await hasta(async () => (await p.locator('#toasts').innerText()).includes('HanColor')), 'con aviso en pantalla');

  await ir(p, '/coordinacion/envios'); await quieta(p);
  ok(await p.locator('.tablero.etapas .col').count() === 5 && await p.locator('.recs .rec').count() >= 2, 'garantías por etapa con sus recordatorios');
  const ch = U.horaChina(), reloj = await p.locator('.china').first().innerText();
  ok(reloj.includes(ch.enHorario ? 'En horario laboral' : 'Fuera de horario') && /China \d\d:\d\d/.test(reloj), 'reloj de China en vivo', reloj);
  await foto(p, '31-garantias', true);
  await p.locator('.rec [data-accion="grupoFab"]').first().click();
  const grupo = await p.locator('#modal').innerText();
  ok(/CASO-\d{4}-\d{4}/.test(grupo) && !/Gráfica|Estampados/.test(grupo), 'aviso al grupo sin nombrar al cliente');
  if (!ch.enHorario) { await p.click('[data-accion="grupoProgramar"]'); ok(await hasta(() => fila(`select 1 from communications where status = 'programado' and send_from > now()`)), 'fuera del horario de China lo deja programado'); } else { await p.click('[data-accion="grupoCopiar"]'); ok(await hasta(() => fila(`select 1 from communications where audience = 'grupo-fabrica'`)), 'en horario de China lo copia'); }
  await quieta(p);
  const rec = p.locator('.rec', { has: p.locator('[data-accion="posponer"]') }).first(), cual = (await rec.innerText()).match(/CASO-\d{4}-\d{4}/)![0];
  await rec.locator('[data-accion="posponer"]').click();
  ok(await hasta(async () => (await fila('select reminder_at from cases where number = $1', [cual])).reminder_at > new Date()), 'posponer guarda la fecha del próximo recordatorio');

  const v = await fila(`select number from cases where type = 'repuesto' and status = 'despachado' limit 1`);
  await ir(p, `/coordinacion/casos/${v.number}`); await quieta(p);
  await p.locator('[data-accion="pestana"][data-v="interno"]').click(); await p.fill('form[data-form="mensajeCoord"] textarea', 'Llega el lunes: avisar a Cristian'); await p.click('form[data-form="mensajeCoord"] button.btn-p');
  ok(await hasta(() => fila(`select 1 from case_messages where case_number = $1 and channel = 'interno' and body like 'Llega el lunes%'`, [v.number])), 'nota interna');
  await quieta(p); await p.fill('form[data-form="costos"] input[name="precio"]', '120'); await p.click('form[data-form="costos"] button');
  ok(await hasta(async () => Number((await fila('select price from cases where number = $1', [v.number])).price) === 120), 'costos');
  await quieta(p); await p.locator('[data-accion="llegada"]').first().click();
  ok(await hasta(async () => (await fila('select status from cases where number = $1', [v.number])).status === 'recibido'), 'registra la llegada');
  await quieta(p); await p.locator('.d-lado [data-accion="modalCerrar"]').first().click(); await p.click('#modal button.btn-p');
  ok((await errorEn(p, '#modal')).includes('cómo se resolvió'), 'no cierra sin contar cómo se resolvió');
  await p.fill('#modal textarea[name="resolucion"]', 'Pieza instalada.'); await p.click('#modal button.btn-p');
  ok(await hasta(async () => (await fila('select closed_at from cases where number = $1', [v.number])).closed_at), 'cierra el caso');
  await quieta(p);
  ok(/Pieza instalada/.test(await p.locator('.registro').innerText()) && /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}/.test(await p.locator('.registro').innerText()), 'todo queda en el historial con fecha y hora');
  ok(!errores.length, 'sin errores', errores);
  await ctx.close();
}],

['HanColor responde y despacha', async () => {
  const c = await fila(`select number, piece from cases where status = 'fabrica' order by factory_referred_at limit 1`);
  const prohibido = (await filas(`select name as v from clients union select legal_name from client_billing_entities union select cuit from client_billing_entities union select full_name from client_contacts union select phone from client_contacts union select address from equipments union select locality from equipments union select full_name from profiles where role in ('coordinacion','tecnico','cliente')`)).map(x => x.v).filter(Boolean);
  const v = await abrir('/'), trafico: string[] = [];
  v.p.on('response', async r => { if (r.url().startsWith(e.url) && !/\/_next\/|\/assets\//.test(r.url())) trafico.push(await r.text().catch(() => '')); });
  await ingresar(v.p, 'hancolor'); await v.p.waitForSelector('.salir');
  const { p } = v;
  ok(await p.locator('.fab-tab').count() === 4 && await p.locator('.fab-lista li').count() >= 1, 'casos ordenados por etapa');
  await ir(p, `/fabrica/caso/${c.number}`);
  ok(await hasta(() => p.evaluate(() => { const i = document.querySelector<HTMLImageElement>('.adjuntos img'); return !i || i.naturalWidth > 0; })), 've la evidencia');
  await foto(p, '40-hancolor', true);
  await p.locator('form[data-form="respuestaFab"] button.btn-p').click();
  ok((await errorEn(p, 'form[data-form="respuestaFab"]')).includes('aprobás'), 'pide decidir');
  await p.locator('.frases .ficha').first().click(); await p.locator('form[data-form="respuestaFab"] button.btn-p').click();
  ok(await hasta(async () => (await fila('select status from cases where number = $1', [c.number])).status === 'aprobado'), 'aprueba la garantía');
  await quieta(p);
  await p.fill('form[data-form="despachoFab"] input[name="guia"]', 'AWB 999-1234 5678'); await p.fill('form[data-form="despachoFab"] input[name="transportista"]', 'Courier'); await p.fill('form[data-form="despachoFab"] input[name="eta"]', enDias(9).slice(0, 10)); await p.locator('form[data-form="despachoFab"] button.btn-p').click();
  const d = await hasta(async () => { const x = await fila('select * from cases where number = $1', [c.number]); return x.status === 'despachado' ? x : null; });
  ok(d && d.waybill === 'AWB 999-1234 5678' && d.shipping_origin === 'HanColor' && /^PED-/.test(d.order_number), 'carga la guía aérea', d && [d.waybill, d.order_number]);
  await quieta(p); await p.fill('#mensaje-fab', 'Enviamos con protección extra.'); await p.locator('form[data-form="mensajeFab"] button.btn-p').click();
  ok(await hasta(() => fila(`select 1 from case_messages where case_number = $1 and channel = 'fabrica' and author_role = 'Fábrica'`, [c.number])), 'escribe a Ricser');
  await ir(p, '/fabrica/avisos'); ok(await p.locator('.mails li').count() >= 2, 'sus mails');
  await p.reload(); await p.waitForSelector('.salir'); await p.waitForTimeout(300);
  const red = trafico.join('\n');
  ok(red.length > 5000 && prohibido.filter(x => red.includes(x)).length === 0, 'en toda la sesión no viajó ni un dato del cliente', prohibido.filter(x => red.includes(x)));
  ok(!/"cost|"price|"precio|clienteId|contactoId/.test(red), 'ni precios ni costos');
  ok((await pedir(p, '/api/accion', { accion: 'despachar', args: [(await fila(`select number from cases where type = 'insumos' or (type = 'repuesto' and factory_referred_at is null) limit 1`)).number, { guia: 'x', transportista: 'y' }, null] })).estado === 404, 'un caso que no le enviaron no existe para ellos');
  ok(!v.errores.length, 'sin errores', v.errores);
  const l = await entrar('matias');
  ok(await hasta(async () => /despach/i.test(await (async () => { await ir(l.p, `/coordinacion/casos/${c.number}`); return texto(l.p); })())), 'Coordinación lo ve despachado');
  await v.ctx.close(); await l.ctx.close();
}],

['Técnico en el celular', async () => {
  const c = await fila(`select c.number, c.equipment_id from cases c join profiles p on p.id = c.technician_id where p.full_name = 'Cristian' and c.status = 'asignada' order by c.scheduled_at limit 1`);
  const { p, ctx, errores } = await entrar('cristian', '/', 390, 844);
  const t = await texto(p);
  ok(t.includes('Mis visitas') && !t.includes('Estampados'), 'solo sus visitas');
  await p.locator(`a.visita[href$="${c.number}"]`).click(); await p.waitForURL(`**/tecnicos/visita/${c.number}`);
  const d = await texto(p);
  ok(/RIP-/.test(d) && /requisitos eléctricos/i.test(d) && !/USD|costo|precio|\bCUIT\b/i.test(d), 'datos de instalación y códigos, sin plata', d.slice(0, 500));
  await foto(p, '50-tecnico', true);
  await p.locator('[data-accion="llegue"]').click();
  ok(await hasta(async () => (await fila('select status from cases where number = $1', [c.number])).status === 'en_sitio'), 'marca que llegó');
  await quieta(p);
  await p.fill('form[data-form="informe"] textarea', 'Correa de eje X cortada. Se necesita reemplazo.');
  await p.locator(`input[data-archivos="inf_${c.number}"]`).last().setInputFiles([{ name: 'correa.jpg', mimeType: 'image/jpeg', buffer: await jpgConGps(p) }, { name: 'informe.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') }]);
  const dos = await previa(p, `inf_${c.number}`);
  ok(dos.anchos.join() === '900' && dos.dice.includes('2 archivos elegidos') && dos.dice.includes('PDF'), 've la foto y el PDF que eligió antes de guardarlos', dos);
  await p.locator('form[data-form="informe"] button[value="guardar"]').click();
  ok(await hasta(async () => (await fila('select count(*)::int n from case_attachments where case_number = $1', [c.number])).n === 2), 'guarda el avance con foto y PDF');
  ok((await fila('select author_name from case_observations where case_number = $1', [c.number])).author_name === 'Cristian', 'firmado por él');
  /* Registro gráfico: cómo encontró el equipo */
  await quieta(p); await p.locator(`input[data-archivos="antes_${c.number}"]`).last().setInputFiles([{ name: 'antes.jpg', mimeType: 'image/jpeg', buffer: await jpgConGps(p) }, { name: 'IMG_1.heic', mimeType: 'image/heic', buffer: Buffer.from('no se puede abrir') }]);
  const antes = p.locator(`#arch-antes_${c.number}`);
  ok(await hasta(async () => (await antes.innerText()).includes('Sin vista previa')) && (await previa(p, `antes_${c.number}`)).anchos.join() === '900', 'si una foto no se puede mostrar lo dice, y las demás se ven', await antes.innerText());
  await p.locator('#registro').scrollIntoViewIfNeeded(); await foto(p, '51-fotos-elegidas');
  await antes.getByRole('button', { name: 'Quitar IMG_1.heic' }).click();
  ok(await antes.locator('li').count() === 1 && (await antes.innerText()).includes('antes.jpg'), 'puede quitar una y dejar las otras');
  await p.locator('form[data-form="fotos"][data-etapa="antes"] button.btn-sm').click();
  ok(await hasta(() => fila(`select 1 from case_attachments where case_number = $1 and stage = 'antes' and not visible_to_client and not visible_to_factory`, [c.number])), 'carga la foto del estado inicial, solo para Ricser');
  ok(await hasta(async () => await antes.count() === 1 && await antes.locator('li').count() === 0) && await p.locator('.etapa').first().locator('button.adj-v img').count() === 1, 'y pasa de elegida a guardada');
  const quePasa = p.locator('section.bloque', { has: p.locator('h2', { hasText: 'Qué pasa' }) });
  ok(await quePasa.locator('.adjuntos li').count() === 2 && !(await quePasa.innerText()).includes('antes.jpg'), 'y no se repite en "Qué pasa"', await quePasa.innerText());
  /* Reporte de garantía: nace derivado y lo ven a la vez Coordinación y HanColor */
  await quieta(p); await p.locator('[data-accion="abrirPieza"]').first().click();
  await p.selectOption('form[data-form="garantia"] select[name="pieza"]', 'Motor de carro'); await p.fill('form[data-form="garantia"] input[name="motivo"]', 'Falla a los pocos meses de instalado');
  await p.locator(`input[data-archivos="gt_${c.number}"]`).last().setInputFiles({ name: 'motor.jpg', mimeType: 'image/jpeg', buffer: await jpgConGps(p) });
  const subidas = contarSubidas(p); await p.locator('form[data-form="garantia"] button.btn-p').click();
  ok((await errorEn(p, 'form[data-form="garantia"]')).includes('Describí la falla') && !subidas.length, 'si falta la falla lo dice antes de subir la foto', subidas.length);
  await p.fill('form[data-form="garantia"] textarea[name="falla"]', 'Motor con juego en el eje.');
  await p.locator('form[data-form="garantia"] button.btn-p').click();
  const z = await hasta(() => fila('select * from cases where origin_case = $1', [c.number]));
  ok(z && z.channel === 'tecnico' && z.type === 'repuesto' && z.equipment_id === c.equipment_id && z.status === 'fabrica' && z.factory_referred_at && z.coverage === 'garantia', 'el reporte de garantía nace derivado a HanColor', z && [z.number, z.status]);
  ok(await hasta(() => fila(`select 1 from case_attachments where case_number = $1 and visible_to_factory`, [z.number])) && await fila(`select 1 from communications where case_number = $1 and audience = 'fabrica' and channel = 'mail'`, [z.number]), 'con la foto para HanColor y su aviso por mail');
  ok(await fila(`select 1 from notifications where case_number = $1 and body like '%Cristian reportó una garantía%'`, [z.number]), 'y a Coordinación le llega el aviso');
  /* Cierre del caso: resumen antes de confirmar, y no se archiva */
  await quieta(p); await p.locator('form[data-form="informe"] label:has(input[value="con-fallas"])').click(); await p.fill('form[data-form="informe"] textarea', 'Queda andando a media velocidad.');
  /* Una foto elegida y sin guardar se perdería al cerrar */
  await p.locator(`input[data-archivos="despues_${c.number}"]`).last().setInputFiles({ name: 'despues.jpg', mimeType: 'image/jpeg', buffer: await jpgConGps(p) });
  await p.locator('form[data-form="informe"] button[value="cerrar"]').click();
  ok((await errorEn(p, 'form[data-form="informe"]')).includes('todavía no las guardaste') && await p.locator('#modal[open]').count() === 0, 'no lo deja cerrar con fotos elegidas y sin guardar');
  await p.locator(`#arch-despues_${c.number}`).getByRole('button', { name: 'Quitar despues.jpg' }).click();
  await p.locator('form[data-form="informe"] button[value="cerrar"]').click();
  await p.waitForSelector('#modal form[data-form="cerrarConfirmado"]');
  const resumen = await p.locator('#modal').innerText();
  ok(resumen.includes('Queda andando a media velocidad.') && resumen.includes('No cargaste fotos del estado final'), 'antes de cerrar muestra el resumen y avisa si faltan las fotos finales', resumen.slice(0, 300));
  await p.locator('#modal button.btn-p').click();
  ok(await hasta(async () => (await fila('select status from cases where number = $1', [c.number])).status === 'informada'), 'cierra el caso sin archivarlo');
  ok((await fila('select operational_status s from equipments where id = $1', [c.equipment_id])).s === 'con-fallas', 'y actualiza el estado del equipo');
  ok((await pedir(p, '/api/accion', { accion: 'llegarASitio', args: [(await fila(`select c.number from cases c join profiles p on p.id = c.technician_id where p.full_name = 'Ian' and c.status = 'asignada' limit 1`)).number, null] })).estado === 404, 'la visita de otro técnico no existe para él');
  ok(!errores.length, 'sin errores', errores);
  await ctx.close();
}],

['Salir: pregunta solo si hay algo sin guardar', async () => {
  await e.db.query('delete from rate_limits');
  const con = async (usuario: string, w?: number, h?: number) => { const v = await abrir('/', w, h), avisos: string[] = []; v.p.on('dialog', d => { avisos.push(d.type()); d.accept().catch(() => null); }); await ingresar(v.p, usuario); await v.p.waitForSelector('.salir'); return { ...v, avisos }; };
  const preguntaron: string[] = [];
  for (const u of ['matias', 'cristian', 'hancolor', 'paula', 'alan']) {
    const v = await con(u);
    await v.p.click('.salir'); await v.p.waitForURL(x => x.pathname === '/');
    if (v.avisos.length || await v.p.locator('.entrada-ingreso').count() !== 1) preguntaron.push(u);
    await v.ctx.close();
  }
  ok(!preguntaron.length, 'sin nada pendiente sale derecho, en los cinco espacios', preguntaron);

  const x = await fila(`select c.number, lower(p.full_name) quien from cases c join profiles p on p.id = c.technician_id where c.type = 'visita' and c.status in ('asignada', 'en_sitio') order by c.number limit 1`), ruta = `/tecnicos/visita/${x.number}`;
  const elegidasEn = (q: Page) => q.locator(`#arch-antes_${x.number} li`);
  const elegirFoto = async (q: Page) => q.locator(`input[data-archivos="antes_${x.number}"]`).last().setInputFiles({ name: 'sin-guardar.jpg', mimeType: 'image/jpeg', buffer: await jpgConGps(q) });
  /* En una ventana aparte: tocar el teléfono abre el cartel de Chrome para elegir con qué llamar, que tapa los clics siguientes */
  const tel = await con(x.quien, 390, 844); await ir(tel.p, ruta); await elegirFoto(tel.p);
  await tel.p.locator('a.acceso[href^="tel:"]').click({ noWaitAfter: true }); await tel.p.waitForTimeout(400);
  ok(!tel.avisos.length && await elegidasEn(tel.p).count() === 1, 'llamar al cliente con fotos sin guardar no pregunta nada', tel.avisos); await tel.ctx.close();

  const { p, ctx, errores, avisos } = await con(x.quien, 390, 844), pregunta = p.locator('#modal[open]'), elegidas = elegidasEn(p);
  await ir(p, ruta); await elegirFoto(p); await p.click('.salir');
  ok((await pregunta.innerText()).includes('¿Salís sin guardar?') && !avisos.length, 'con una foto sin guardar, pregunta el portal y no el navegador', avisos);
  await foto(p, '55-salir-sin-guardar');
  ok((await pedir(p, '/api/datos?desde=0')).estado === 200, 'y pregunta antes de cerrar la sesión');
  await pregunta.getByRole('button', { name: 'Volver' }).click();
  ok(await pregunta.count() === 0 && await elegidas.count() === 1 && new URL(p.url()).pathname === ruta, 'si se arrepiente, todo sigue como estaba');
  await p.evaluate(() => location.reload()); await hasta(() => avisos.length > 0);
  ok(avisos.join() === 'beforeunload', 'si recarga sin querer, ahí sí avisa el navegador', avisos);
  await p.waitForLoadState(); await p.waitForSelector('.salir'); avisos.length = 0;
  await elegirFoto(p); await p.click('.salir'); await pregunta.getByRole('button', { name: 'Salir igual' }).click();
  await p.waitForURL(u => u.pathname === '/');
  ok(!avisos.length && (await ctx.cookies()).filter(c => c.name.startsWith('sb-') && c.value).length === 0, 'y si elige salir igual, sale sin otra pregunta', avisos);
  ok(!errores.length, 'sin errores', errores);
  await ctx.close();

  /* Un alta que se cierra sin crear ya está descartada: no cuenta como algo pendiente */
  const m = await con('matias'), taller = await fila(`select q.id, q.client_id from equipments q where not exists (select 1 from cases c where c.equipment_id = q.id and c.type = 'taller' and c.closed_at is null) limit 1`);
  await ir(m.p, `/coordinacion/equipos/${taller.id}`); await m.p.locator('[data-accion="ingresoTaller"]').first().click();
  await m.p.locator('#modal input[data-archivos="alta_taller"]').last().setInputFiles({ name: 'golpe.jpg', mimeType: 'image/jpeg', buffer: await jpgConGps(m.p) });
  ok(await m.p.locator('#arch-alta_taller li').count() === 1, 'elige una foto al ingresar un equipo');
  await m.p.keyboard.press('Escape'); await m.p.waitForTimeout(150); await m.p.click('.salir'); await m.p.waitForURL(u => u.pathname === '/');
  ok(!m.avisos.length && !m.errores.length, 'si cierra el alta sin crearla, sale derecho', [m.avisos, m.errores]);
  await m.ctx.close();
}],

['Taller de punta a punta', async () => {
  const { p, ctx, errores } = await entrar('rocio');
  const g = await fila(`select id, client_id from equipments where serial = 'DTG2-26-0044'`);
  await ir(p, `/coordinacion/equipos/${g.id}`);
  await p.locator('[data-accion="ingresoTaller"]').first().click();
  await p.fill('#modal textarea[name="descripcion"]', 'No imprime el blanco.'); await p.locator('#modal label:has(input[value="Cable de alimentación"])').click();
  await p.locator('#modal label:has(input[name="cobertura"][value="cargo"]), #modal label:has(input[value="cargo"])').first().click().catch(() => p.locator('#modal select[name="cobertura"]').selectOption('cargo'));
  await p.locator('#modal form button.btn-p').click();
  const c0 = await hasta(() => fila(`select * from cases where equipment_id = $1 and type = 'taller' and status = 'ingresado'`, [g.id]));
  ok(c0 && c0.workshop.accesorios[0] === 'Cable de alimentación' && c0.coverage === 'cargo', 'ingresa el equipo', c0 && [c0.number, c0.coverage]);
  const n = c0.number, taller = async () => (await fila('select workshop, workshop_draft, status, price from cases where number = $1', [n]));
  await p.waitForURL(`**/casos/${n}`); await quieta(p);
  const w0 = await popup(ctx, () => p.locator('[data-accion="comprobante"][data-de="ingreso"]').click());
  ok((await w0.n.locator('body').innerText()).includes('Comprobante de ingreso al taller') && (await w0.n.locator('body').innerText()).includes(`${e.url}/seguimiento/${n}`) && !/ficticios|demostración/.test(await w0.n.locator('body').innerText()), 'comprobante de ingreso para imprimir');
  await w0.n.close();
  await p.locator('form[data-form="tallerIniciar"] select[name="tecnico"]').selectOption({ label: 'Marcos' }); await p.fill('form[data-form="tallerIniciar"] input[name="prometido"]', enDias(6).slice(0, 10)); await p.locator('form[data-form="tallerIniciar"] button').click();
  ok(await hasta(async () => (await taller()).status === 'diagnostico'), 'empieza el diagnóstico'); await quieta(p);
  for (const [pieza, cant] of [['Placa principal', '1'], ['Correa dentada', '1']]) { await p.fill('form[data-form="repSumar"] input[name="pieza"]', pieza); await p.fill('form[data-form="repSumar"] input[name="cantidad"]', cant); await p.locator('form[data-form="repSumar"] button').click(); await hasta(async () => (await taller()).workshop.repuestos.some((r: any) => r.pieza === pieza)); await quieta(p); }
  const rep = (x: string) => p.locator('#tal-repuestos tbody tr', { hasText: x });
  ok(/Hay 1 en Cajón 3/.test(await rep('Placa principal').innerText()) && /No figura/.test(await rep('Correa dentada').innerText()), 'dice qué hay y dónde, y qué falta');
  await rep('Placa principal').locator('[data-accion="repReservar"]').click();
  ok(await hasta(async () => (await taller()).workshop.repuestos.find((r: any) => r.pieza === 'Placa principal').estado === 'reservado'), 'reserva'); await quieta(p);
  ok((await fila(`select quantity from stock_items where part = 'Placa principal'`)).quantity === 1, 'sin descontar todavía');
  await rep('Correa dentada').locator('[data-accion="repPedir"]').click(); await p.locator('#modal label:has(input[value="proveedor"])').click(); await p.fill('#modal input[name="proveedor"]', 'Correas Rosario'); await p.locator('#modal button.btn-p').click();
  ok(await hasta(async () => (await taller()).workshop.repuestos.find((r: any) => r.pieza === 'Correa dentada').proveedor === 'Correas Rosario'), 'pide lo que falta a otro proveedor'); await quieta(p);

  await p.locator('#tal-presupuesto [data-accion="preEmpezar"]').click(); await p.waitForTimeout(150);
  await p.locator('.pre-editor input[data-campo="cantidad"]').first().fill('2.5'); await p.locator('.pre-editor input[data-campo="unitario"]').last().fill('35.5');
  ok((await p.locator('.pre-total').innerText()).includes('USD 353'), 'el total se actualiza al escribir', await p.locator('.pre-total').innerText());
  ok(await hasta(async () => (await taller()).workshop_draft?.lineas?.[0]?.cantidad === '2.5', 5000), 'el borrador se guarda solo');
  await p.reload(); await p.waitForSelector('.pre-editor');
  ok(await p.locator('.pre-editor input[data-campo="cantidad"]').first().inputValue() === '2.5', 'y sigue ahí al recargar');
  await p.fill('form[data-form="tallerSeguir"] textarea[name="diagnostico"]', 'Placa con pista cortada y correa gastada.'); await p.locator('#tal-presupuesto [data-accion="preMandar"]').click();
  await p.waitForSelector('#wa-texto');
  ok(/- Placa principal: USD 255/.test(await p.inputValue('#wa-texto')) && /Total: USD 353\./.test(await p.inputValue('#wa-texto')), 'manda los renglones por WhatsApp');
  const t1 = await taller();
  ok(t1.status === 'presupuesto' && t1.workshop.presupuestos[0].numero.startsWith('PRE-') && Number(t1.price) === 353 && t1.workshop_draft === null, 'queda la versión enviada', [t1.status, t1.price]);
  await p.keyboard.press('Escape');
  const cli = await entrar('nicolas');
  await ir(cli.p, `/clientes/pedidos/${n}`);
  ok(/Esperando tu aprobación/.test(await texto(cli.p)) && !/353|USD/.test(await texto(cli.p)), 'el cliente ve que falta su aprobación, sin el importe');
  await cli.ctx.close();
  await p.locator('.d-lado [data-accion="tallerRespuesta"][data-ok="1"]').click(); await p.locator('#modal button.btn-p').click();
  ok(await hasta(async () => (await taller()).status === 'repuesto'), 'aprobado: espera la correa'); await quieta(p);
  await rep('Correa dentada').locator('[data-accion="repLlego"]').click(); await hasta(async () => (await taller()).workshop.repuestos.find((r: any) => r.pieza === 'Correa dentada').estado === 'llego'); await quieta(p);
  await p.locator('form[data-form="tallerSeguir"] button[value="reparar"]').click(); await hasta(async () => (await taller()).status === 'reparacion'); await quieta(p);
  await p.locator('form[data-form="tallerTerminar"] button[value="listo"]').click();
  ok((await errorEn(p, 'form[data-form="tallerTerminar"]')).includes('qué técnico'), 'no termina sin decir quién reparó');
  await p.locator('form[data-form="repAnotar"] select[name="tecnico"]').selectOption({ label: 'Marcos' }); await p.fill('form[data-form="repAnotar"] input[name="horas"]', '2,5'); await p.fill('form[data-form="repAnotar"] textarea[name="trabajo"]', 'Cambio de placa y correa.'); await p.locator('form[data-form="repAnotar"] button').click();
  ok(await hasta(async () => (await taller()).workshop.reparaciones[0]?.horas === 2.5), 'anota técnico, horas y repuestos'); await quieta(p);
  ok((await fila(`select quantity from stock_items where part = 'Placa principal'`)).quantity === 0, 'ahora sí sale del depósito');
  await foto(p, '60-taller', true);
  await p.locator('form[data-form="tallerTerminar"] button[value="listo"]').click(); await hasta(async () => (await taller()).status === 'listo'); await quieta(p);
  await p.locator('[data-accion="tallerEntregar"]').click(); await p.locator('#modal label:has(input[value="Cable de alimentación"])').click(); await p.locator('#modal input[name="conforme"]').check(); await p.locator('#modal button.btn-p').click();
  ok(await hasta(async () => (await taller()).status === 'cerrado'), 'entrega y cierra'); await quieta(p);
  const w1 = await popup(ctx, () => p.locator('[data-accion="comprobante"][data-de="entrega"]').click()), hoja = await w1.n.locator('body').innerText();
  ok(hoja.includes('Marcos') && hoja.includes('Placa principal × 1'), 'la entrega impresa dice quién reparó y qué cambió'); await w1.n.close();
  await ir(p, '/coordinacion/taller/repuestos');
  ok(await p.locator('#res-stock tbody tr').count() === 8 && (await texto(p)).includes('Para reponer'), 'depósito');
  ok(!errores.length, 'sin errores', errores);
  await ctx.close();
}],

['Taller: el técnico ve el equipo a su cargo', async () => {
  const c = await fila(`select c.number, e.model from cases c join equipments e on e.id = c.equipment_id join profiles p on p.id = c.technician_id
    where c.type = 'taller' and c.status in ('diagnostico', 'presupuesto', 'repuesto', 'reparacion', 'prueba') and p.full_name = 'Marcos' order by c.number limit 1`);
  /* Coordinación se lo pasa a Ian desde la ficha del ingreso */
  const r = await entrar('rocio');
  await ir(r.p, `/coordinacion/casos/${c.number}`);
  await elegir(r.p, 'form[data-form="tallerTecnico"] select[name="tecnico"]', 'Ian'); await r.p.locator('form[data-form="tallerTecnico"] button').click();
  ok(await hasta(async () => (await fila('select p.full_name from cases c join profiles p on p.id = c.technician_id where c.number = $1', [c.number])).full_name === 'Ian'), 'Coordinación cambia el técnico a cargo');
  ok(await hasta(() => fila(`select 1 from audit_logs where action = 'Cambió el técnico del taller' and detail like 'Marcos → Ian%'`)), 'y queda en el historial');
  await foto(r.p, '57-taller-tecnico-a-cargo', true);
  /* Ian lo ve en el celular y anota lo que encontró */
  const t = await entrar('ian', '/', 390, 844), lista = await texto(t.p);
  ok(lista.includes('Equipos en el taller a tu cargo') && lista.includes(c.model), 'le aparece en su portal', lista.slice(0, 300));
  await t.p.locator(`a[href="/tecnicos/taller/${c.number}"]`).click(); await t.p.waitForSelector('form[data-form="notaTaller"]');
  const vista = await texto(t.p);
  await foto(t.p, '58-tecnico-taller', true);
  ok(/dónde está/i.test(vista) && /qué dejó/i.test(vista) && /sin cargo/i.test(vista) && !/USD|U\$S|\$\s?\d/.test(vista), 've el equipo, dónde está y qué dejó el cliente, sin precios');
  await t.p.fill('form[data-form="notaTaller"] textarea', 'Rodamiento cambiado. Falta el sensor de encoder.'); await t.p.locator('form[data-form="notaTaller"] button').click();
  ok(await hasta(() => fila(`select 1 from case_observations where case_number = $1 and author_name = 'Ian' and body like 'Rodamiento cambiado%'`, [c.number])), 'su nota queda firmada en el caso');
  ok(await hasta(() => fila(`select 1 from notifications where case_number = $1 and body like '%Ian anotó en el taller%'`, [c.number])), 'y a Coordinación le llega el aviso');
  /* Coordinación ve la nota en el caso */
  await r.p.reload(); await r.p.waitForSelector('.salir');
  ok(await hasta(async () => { const x = await texto(r.p); return x.includes('Notas del técnico') && x.includes('Rodamiento cambiado'); }), 'Coordinación ve la nota en el caso');
  /* Otro técnico no lo abre ni anota en él */
  const l = await entrar('leonardo');
  await l.p.goto(`${e.url}/tecnicos/taller/${c.number}`); await l.p.waitForSelector('.salir');
  ok((await texto(l.p)).includes('no está a tu cargo'), 'otro técnico no lo puede abrir');
  ok((await pedir(l.p, '/api/accion', { accion: 'notaTaller', args: [c.number, 'x', null] })).estado === 404, 'ni anotar por la API');
  ok(![r, t, l].some(v => v.errores.length), 'sin errores', [r, t, l].flatMap(v => v.errores));
  await r.ctx.close(); await t.ctx.close(); await l.ctx.close();
}],

['Coordinación: filtros, reasignar y devolución', async () => {
  const m = await entrar('matias'), est = await fila(`select id from clients where name = 'Estampados Litoral'`);
  await ir(m.p, '/coordinacion/casos');
  await m.p.selectOption('select[data-k="cliente"]', est.id); await m.p.waitForTimeout(150);
  const filas1 = await m.p.locator('#res-casos tbody tr').allInnerTexts();
  ok(filas1.length > 0 && filas1.every(x => x.includes('Estampados Litoral')), 'filtra por cliente', filas1.length);
  await m.p.selectOption('select[data-k="cliente"]', ''); await m.p.locator('input[data-cambio="filtroTaller"]').check(); await m.p.waitForTimeout(150);
  const enTaller = (await fila(`select count(*)::int n from cases where type = 'taller' and status in ('ingresado', 'diagnostico', 'presupuesto', 'repuesto', 'reparacion', 'prueba', 'listo')`)).n;
  await foto(m.p, '60-casos-filtros');
  ok(await m.p.locator('#res-casos tbody tr').count() === enTaller, 'solo los equipos que están en el taller', [await m.p.locator('#res-casos tbody tr').count(), enTaller]);
  /* Reasignar una visita y que quede en el historial */
  const v = await fila(`select c.number from cases c join profiles p on p.id = c.technician_id where c.type = 'visita' and c.status = 'asignada' and p.full_name = 'Ian' limit 1`);
  await ir(m.p, `/coordinacion/casos/${v.number}`);
  await elegir(m.p, 'form[data-form="reasignar"] select[name="tecnico"]', 'Mariano'); await m.p.locator('form[data-form="reasignar"] button').click();
  ok(await hasta(async () => (await fila('select p.full_name from cases c join profiles p on p.id = c.technician_id where c.number = $1', [v.number])).full_name === 'Mariano'), 'reasigna la visita');
  ok(await hasta(() => fila(`select 1 from audit_logs where action = 'Reasignó el técnico' and detail = 'Ian → Mariano' and case_number = $1 and user_name = 'Matías'`, [v.number])), 'y queda quién estaba, quién la toma, cuándo y quién la cambió');
  /* Mariano la cierra desde el celular, con fotos */
  const t = await entrar('mariano', '/', 390, 844);
  await t.p.locator(`a.visita[href$="${v.number}"]`).click(); await t.p.waitForURL(`**/tecnicos/visita/${v.number}`);
  await t.p.locator('[data-accion="llegue"]').click(); await hasta(async () => (await fila('select status from cases where number = $1', [v.number])).status === 'en_sitio'); await quieta(t.p);
  for (const etapa of ['antes', 'despues']) {
    await t.p.locator(`input[data-archivos="${etapa}_${v.number}"]`).last().setInputFiles({ name: `${etapa}.jpg`, mimeType: 'image/jpeg', buffer: await jpgConGps(t.p) });
    await t.p.locator(`form[data-form="fotos"][data-etapa="${etapa}"] button.btn-sm`).click();
    await hasta(() => fila('select 1 from case_attachments where case_number = $1 and stage = $2', [v.number, etapa])); await quieta(t.p);
  }
  await t.p.locator('form[data-form="informe"] label:has(input[value="operativo"])').click(); await t.p.fill('form[data-form="informe"] textarea', 'Limpieza general y test de boquillas correcto.');
  await t.p.locator('form[data-form="informe"] button[value="cerrar"]').click(); await t.p.waitForSelector('#modal form[data-form="cerrarConfirmado"]');
  await foto(t.p, '61-cierre-tecnico');
  ok(!(await t.p.locator('#modal').innerText()).includes('No cargaste fotos'), 'con las fotos finales no avisa nada');
  await t.p.locator('#modal button.btn-p').click();
  ok(await hasta(async () => (await fila('select status from cases where number = $1', [v.number])).status === 'informada'), 'el técnico cierra el caso');
  /* Coordinación ve el cierre técnico y las fotos, hace la devolución y archiva */
  await m.p.reload(); await m.p.waitForSelector('.salir');
  ok(await hasta(async () => { const x = await texto(m.p); return x.includes('Cierre técnico') && x.includes('Registro gráfico'); }), 'Coordinación ve el cierre técnico y el registro gráfico');
  await foto(m.p, '62-devolucion', true);
  ok(await m.p.locator('.registro-grafico .adj-v').count() >= 2, 'con las fotos de antes y después');
  await m.p.locator('.d-lado [data-accion="modalCerrar"]').first().click(); await m.p.fill('#modal textarea[name="resolucion"]', 'Hicimos el mantenimiento: el equipo quedó andando bien.'); await m.p.click('#modal button.btn-p');
  ok(await hasta(async () => { const x = await fila('select status, resolution from cases where number = $1', [v.number]); return x.status === 'cerrado' && x.resolution.startsWith('Hicimos el mantenimiento'); }), 'escribe la devolución para el cliente y archiva');
  await t.p.reload(); await t.p.waitForSelector('#registro');
  ok(await t.p.locator('#registro .adjuntos li').count() === 2 && await t.p.locator('#registro input[type="file"]').count() === 0, 'con el caso cerrado, el técnico sigue viendo sus fotos y ya no puede sumar otras');
  ok(![m, t].some(x => x.errores.length), 'sin errores', [m, t].flatMap(x => x.errores));
  await m.ctx.close(); await t.ctx.close();
}],

['Garantía con número de HanColor, pedidos a HanColor y consultas', async () => {
  /* El número de caso de garantía que da HanColor, para avisarle al cliente */
  const tc = await entrar('cristian'), visita = await fila(`select c.number from cases c join profiles p on p.id = c.technician_id where c.type = 'visita' and c.status in ('asignada', 'en_sitio', 'informada') and p.full_name = 'Cristian' limit 1`);
  const rg = await pedir(tc.p, '/api/accion', { accion: 'reportarGarantia', args: [visita.number, { pieza: 'Damper', motivo: 'Pierde tinta', falla: 'Damper con pérdida en la unión.', archivos: [] }, null] });
  const rep = rg.j && rg.j.resultado && rg.j.resultado.caso;
  ok(rep && (await fila('select status from cases where number = $1', [rep.numero])).status === 'fabrica', 'el técnico reporta la garantía', rg);
  const h = await entrar('hancolor');
  ok(await hasta(async () => (await texto(h.p)).includes(rep.numero)), 'HanColor la ve en su lista sin que Coordinación la derive');
  const m = await entrar('matias');
  await ir(m.p, `/coordinacion/casos/${rep.numero}`);
  await m.p.fill('form[data-form="reclamo"] input[name="reclamo"]', 'HC-RMA-7781'); await m.p.locator('form[data-form="reclamo"] button').click();
  ok(await hasta(async () => (await fila('select factory_claim from cases where number = $1', [rep.numero])).factory_claim === 'HC-RMA-7781'), 'Coordinación carga el número de garantía de HanColor');
  await foto(m.p, '63-garantia-numero', true);
  await m.p.locator('button:has-text("Avisarle al cliente el número")').click(); await m.p.waitForSelector('#wa-texto');
  ok((await m.p.inputValue('#wa-texto')).includes('HC-RMA-7781'), 'y el WhatsApp al cliente ya lo lleva');
  await m.p.keyboard.press('Escape');
  /* Pedido de un repuesto a HanColor desde una reparación */
  const r = await entrar('rocio'), tal = await fila(`select number from cases where type = 'taller' and status in ('diagnostico', 'presupuesto', 'repuesto', 'reparacion', 'prueba') order by number limit 1`);
  await ir(r.p, `/coordinacion/casos/${tal.number}`);
  await r.p.fill('form[data-form="repSumar"] input[name="pieza"]', 'Rodillo de presión'); await r.p.locator('form[data-form="repSumar"] button').click();
  const linea = await hasta(() => fila(`select x ->> 'id' as id from cases c, jsonb_array_elements(c.workshop -> 'repuestos') x where c.number = $1 and x ->> 'pieza' = 'Rodillo de presión'`, [tal.number]));
  await quieta(r.p); await r.p.locator(`[data-accion="repPedir"][data-id="${linea.id}"]`).click();
  await r.p.locator('#modal label:has(input[value="compra"])').click(); await r.p.locator('#modal button.btn-p').click();
  const o = await hasta(() => fila(`select id, status from stock_orders where case_number = $1 and line_id = $2 and supplier = 'HanColor'`, [tal.number, linea.id]));
  ok(o && o.status === 'pedido', 'Coordinación le pide el repuesto a HanColor desde la reparación');
  ok(await hasta(() => fila(`select 1 from audit_logs where action = 'Pidió un repuesto a HanColor' and case_number = $1`, [tal.number])), 'y queda en el historial del caso');
  await h.p.goto(`${e.url}/fabrica/pedidos`); await h.p.waitForSelector(`form[data-form="despachoPedido"][data-id="${o.id}"]`);
  ok(!/USD|\$\s?\d|Estampados|Gráfica|CASO-\d/i.test(await texto(h.p)), 'HanColor ve el pedido sin precios, sin cliente y sin el caso', (await texto(h.p)).slice(0, 300));
  await foto(h.p, '64-fabrica-pedidos', true);
  await h.p.fill(`form[data-form="despachoPedido"][data-id="${o.id}"] input[name="guia"]`, 'AWB 999-1234'); await h.p.locator(`form[data-form="despachoPedido"][data-id="${o.id}"] button`).click();
  ok(await hasta(async () => (await fila('select status, waybill from stock_orders where id = $1', [o.id])).waybill === 'AWB 999-1234'), 'HanColor lo despacha con la guía');
  await r.p.goto(`${e.url}/coordinacion/taller/repuestos`); await r.p.waitForSelector('.salir');
  ok(await hasta(async () => (await texto(r.p)).includes('AWB 999-1234')), 'Ricser ve la guía en el depósito');
  await r.p.locator(`[data-accion="stockLlego"][data-id="${o.id}"]`).click();
  ok(await hasta(async () => (await fila(`select x ->> 'estado' as e from cases c, jsonb_array_elements(c.workshop -> 'repuestos') x where c.number = $1 and x ->> 'id' = $2`, [tal.number, linea.id])).e === 'llego'), 'cuando llega, queda para esa reparación');
  /* Consultas entre técnicos */
  await tc.p.goto(`${e.url}/tecnicos/consultas?caso=${encodeURIComponent(visita.number)}`); await tc.p.waitForSelector('form[data-form="consultaNueva"]');
  await tc.p.fill('form[data-form="consultaNueva"] textarea', '¿Alguien vio que el carro haga ruido después de cambiar la correa?'); await tc.p.locator('form[data-form="consultaNueva"] button').click();
  const q = await hasta(() => fila(`select id, case_number, equipment_model, author_name from tech_questions where body like '¿Alguien vio que el carro%'`));
  ok(q && q.case_number === visita.number && q.equipment_model && q.author_name === 'Cristian', 'el técnico comparte el caso que está estudiando');
  const ian = await entrar('ian', '/tecnicos/consultas', 390, 844);
  ok((await texto(ian.p)).includes('¿Alguien vio que el carro') && !(await texto(ian.p)).includes('Gráfica Del Plata'), 'otro técnico la ve, sin datos del cliente');
  const tarjeta = ian.p.locator(`a.consulta[href="/tecnicos/consultas/${q.id}"]`), estilo = await tarjeta.evaluate(x => { const s = getComputedStyle(x); return [s.textDecorationLine, s.borderTopWidth]; });
  ok(estilo.join() === 'none,1px' && /Abierta/.test(await tarjeta.innerText()) && /Sin respuestas/.test(await tarjeta.innerText()), 'cada consulta es una tarjeta con su estado', [estilo, await tarjeta.innerText()]);
  await foto(ian.p, '65a-consultas', true);
  await ian.p.locator(`a[href="/tecnicos/consultas/${q.id}"]`).click(); await ian.p.waitForSelector('form[data-form="consultaResponder"]');
  await ian.p.fill('form[data-form="consultaResponder"] textarea', 'Revisá la tensión de la correa nueva.'); await ian.p.locator('form[data-form="consultaResponder"] button').click();
  ok(await hasta(() => fila(`select 1 from tech_answers where question_id = $1 and author_name = 'Ian'`, [q.id])), 'y le responde');
  ok(await hasta(async () => (await ian.p.locator('.respuestas .hilo').innerText()).includes('Revisá la tensión')), 'y la respuesta se lee en la conversación');
  await foto(ian.p, '65-consulta', true);
  await ir(ian.p, '/tecnicos/consultas'); ok(/1 respuesta/.test(await tarjeta.innerText()), 'la tarjeta cuenta las respuestas', await tarjeta.innerText());
  await tc.p.goto(`${e.url}/tecnicos/consultas/${q.id}`); await tc.p.waitForSelector('[data-accion="consultaResuelta"]'); await tc.p.locator('[data-accion="consultaResuelta"]').click();
  ok(await hasta(async () => (await fila('select solved from tech_questions where id = $1', [q.id])).solved), 'quien preguntó la marca como resuelta');
  const cli = await entrar('paula');
  await cli.p.goto(`${e.url}/tecnicos/consultas`); ok(new URL(cli.p.url()).pathname === '/clientes', 'un cliente no puede entrar a las consultas');
  ok(![tc, h, m, r, ian, cli].some(x => x.errores.length), 'sin errores', [tc, h, m, r, ian, cli].flatMap(x => x.errores));
  for (const x of [tc, h, m, r, ian, cli]) await x.ctx.close();
}],

['Importar el Excel de Nexa', async () => {
  const { p, ctx, errores } = await entrar('matias');
  const archivo = join(tmpdir(), `nexa-${Date.now()}.xlsx`), T = (v: string) => ({ value: v, type: String }), N = (v: number) => ({ value: v, type: Number }), F = (v: string) => ({ value: new Date(`${v}T00:00:00Z`), type: Date, format: 'dd/mm/yyyy' });
  /* Como sale de un sistema de gestión: un título arriba, columnas en otro orden, CUIT como número y fechas de Excel */
  await writeXlsx([[T('Listado de clientes y equipos')], [null], ['Nro. de Serie', 'Empresa', 'CUIT', 'Razón Social', 'Modelo', 'Dirección', 'Ciudad', 'Contacto', 'Teléfono', 'E-mail', 'Lote', 'Fecha de instalación', 'Garantía hasta'].map(T),
    [T('IMP-0001'), T('Gráfica Pampa'), N(30000000610), T('Gráfica Pampa S.R.L.'), T('DTF Textil 4 cabezales'), T('Av. Spinetto 450'), T('Santa Rosa'), T('Lucas Herrera'), T('2954 555-0190'), T('lucas@pampa.example'), T('L2025-09'), F('2025-09-12'), F('2027-09-12')],
    [T('IMP-0002'), T('Gráfica Pampa'), N(30000000610), T('Gráfica Pampa Norte S.A.'), T('Plotter de corte Skycut'), T('Av. Spinetto 450'), T('Santa Rosa'), T('Lucas Herrera'), T('2954 555-0190'), T('lucas@pampa.example'), T('L2025-09'), F('2025-09-12'), null],
    [T('IMP-0003'), T('Gráfica Pampa'), N(30000000628), T('Pampa Textil S.A.'), T('Calandra 1726'), T('Belgrano 10'), T('Toay'), null, null, null, T('L2025-03'), null, null],
    [T('CP25-25-0112'), T('Otra Gráfica'), N(30000000636), T('Otra S.A.'), T('DTG 1 estación'), T('San Martín 1'), T('Salta'), null, null, null, null, null, null],
    [T('IMP-0005'), T('Robacuit'), N(30000000110), T('X S.A.'), T('DTG 1 estación'), T('San Martín 1'), T('Salta'), null, null, null, null, null, null],
    [T('IMP-0006'), T('Sin CUIT SRL'), null, null, T('DTG 1 estación'), T('San Martín 1'), T('Salta'), null, null, null, null, null, null]] as any).toFile(archivo);
  await ir(p, '/coordinacion/clientes');
  await p.locator('[data-accion="importar"]').click(); await p.locator('input[data-cambio="archivoImportar"]').setInputFiles(archivo);
  await p.waitForSelector('#modal .previa');
  const v = await p.locator('#modal .previa tbody tr').allInnerTexts();
  ok(v.length === 6 && v.filter(x => x.includes('Error')).length === 3, 'vista previa con los errores marcados', v.map(x => x.replace(/\s+/g, ' ').slice(0, 90)));
  ok(v[3].includes('Número de serie repetido') && v[4].includes('ya es de Gráfica Del Plata') && v[5].includes('Falta cuit') && v[0].includes('30-00000061-0') && v[0].startsWith('4'), 'explica cada uno y numera como el Excel');
  ok((await fila(`select count(*)::int n from equipments where serial like 'IMP-%'`)).n === 0, 'antes de confirmar no guarda nada');
  await foto(p, '70-excel');
  await p.locator('[data-accion="confirmarImportar"]').click();
  const i = await hasta(async () => { const x = await filas(`select e.serial, e.address, e.installed_on::text as inst, e.warranty_until::text as gar, c.name, b.legal_name from equipments e join clients c on c.id = e.client_id join client_billing_entities b on b.id = e.billing_entity_id where e.serial like 'IMP-%' order by 1`); return x.length ? x : null; });
  ok(i && i.length === 3 && i.every((x: any) => x.name === 'Gráfica Pampa') && i[0].inst === '2025-09-12' && i[0].gar === '2027-09-12' && i[2].legal_name === 'Pampa Textil S.A.', 'inserta clientes, razones sociales y equipos en la base', i);
  ok((await fila(`select count(*)::int n from client_billing_entities b join clients c on c.id = b.client_id where c.name = 'Gráfica Pampa'`)).n === 2, 'con doble facturación, sin duplicar el cliente');
  ok((await fila(`select count(*)::int n from audit_logs where action = 'Importó un equipo desde Nexa'`)).n === 3, 'y queda en el historial');
  await quieta(p); await p.locator('[data-accion="importar"]').click();
  const [d] = await Promise.all([p.waitForEvent('download'), p.locator('[data-accion="plantilla"]').click()]);
  ok(d.suggestedFilename().endsWith('.xlsx') && (await readFile((await d.path())!)).subarray(0, 2).toString() === 'PK', 'la plantilla es un Excel de verdad');
  ok(!errores.length, 'sin errores', errores);
  await ctx.close();
}],

['Administrador General: informes, supervisión y cuentas', async () => {
  const { p, ctx, errores } = await entrar('alan');
  await p.waitForSelector('.kpis');
  const t = await texto(p);
  ok(t.includes('Cierre de') && /Mejoró|Empeoró/.test(t) && t.includes('Fallas a reevaluar') && t.includes('Damper'), 'cierre de mes con comparación y fallas recurrentes');
  await foto(p, '80-cierre', true);
  await ir(p, '/admin/tecnicos'); const tt = await texto(p); ok(tt.includes('Efectividad') && ['Cristian', 'Hugo', 'Jonathan', 'Leonardo', 'Ian', 'Marcos', 'Mariano'].every(x => tt.includes(x)), 'servicios y efectividad de los siete técnicos', tt.slice(0, 300));
  await ir(p, '/admin/coordinadores'); const co = await texto(p); ok(co.includes('Matías') && co.includes('Rocío') && co.includes('Técnicos a cargo'.toUpperCase()) || /técnicos a cargo/i.test(co), 'desglose por coordinador con sus técnicos');
  await ir(p, '/admin/coordinacion'); ok(/primera respuesta promedio/i.test(await texto(p)), 'tiempo de respuesta de cada coordinador');
  await p.selectOption('select[data-cambio="mesAdmin"]', U.mesActual()); ok(await hasta(async () => /Mes en curso/.test(await texto(p))), 'se puede ver el mes en curso');
  await ir(p, '/admin/supervision'); const s = await texto(p);
  ok(s.includes('Carga por coordinador') && s.includes('Casos abiertos'), 'supervisión general'); await foto(p, '81-supervision', true);
  await p.locator('#vista tr[data-href*="/admin/casos/"]').first().click(); await p.waitForURL('**/admin/casos/**');
  ok(await p.locator('#vista form, #vista [data-accion="modalCerrar"]').count() === 0 && (await texto(p)).includes('Historial del caso'), 'puede ver un caso entero, sin tocarlo');

  await ir(p, '/admin/usuarios'); await foto(p, '82-usuarios', true);
  ok((await texto(p)).includes('Paula Medina') && await p.locator('#vista tbody tr').count() === 16, 'las 16 cuentas: el equipo, HanColor y los clientes');
  await p.mouse.move(700, 500); await p.mouse.wheel(0, 300); await p.waitForTimeout(250); const antes = await p.evaluate(() => scrollY);
  await p.evaluate(() => { const b = [...document.querySelectorAll('[data-accion="cuentaEditar"]')].filter(x => { const r = x.getBoundingClientRect(); return r.top > 100 && r.bottom < innerHeight; }); (b[b.length - 1] as HTMLElement).click(); });
  await p.waitForSelector('#modal form'); await p.mouse.move(30, 600); await p.mouse.wheel(0, 900); await p.waitForTimeout(300);
  ok(antes > 0 && await p.evaluate(() => scrollY) === antes, 'con una ventana abierta, la rueda no mueve la página de atrás', [antes, await p.evaluate(() => scrollY)]);
  await p.keyboard.press('Escape'); await p.locator('[data-accion="cuentaNueva"]').click(); await p.locator('#modal label:has(input[value="tecnico"])').click();
  await p.fill('#modal input[name="nombre"]', 'Diego Pereyra'); await p.fill('#modal input[name="correo"]', 'Diego@Ricser.example'); await p.fill('#modal input[name="telefono"]', '351 555-0119'); await p.locator('#modal form button.btn-p').click();
  ok((await errorEn(p, '#modal')).includes('coordinador'), 'un técnico necesita un coordinador');
  ok((await fila(`select count(*)::int n from auth.users where email = 'diego@ricser.example'`)).n === 0, 'y no queda una cuenta a medias');
  await p.locator('#modal select[name="coordinadorId"]').selectOption({ label: 'Matías' }); await p.locator('#modal form button.btn-p').click();
  await p.waitForSelector('#modal .msg-previa');
  const enlace = (await p.locator('#modal .msg-previa').innerText()).match(/https?:\S+/)![0];
  ok(enlace.startsWith(`${e.url}/clave?token_hash=`), 'da un enlace para elegir la clave'); await foto(p, '83-enlace');
  ok((await p.locator('#modal a.btn-wa').getAttribute('href'))!.startsWith('https://wa.me/549351'), 'listo para mandar por WhatsApp');
  const nuevo = await abrir(enlace.replace(e.url, ''));
  await nuevo.p.reload(); // abrirlo dos veces (o la vista previa de WhatsApp) no lo gasta
  await nuevo.p.fill('input[name="clave"]', 'corta'); await nuevo.p.fill('input[name="repetida"]', 'corta');
  await nuevo.p.evaluate(() => document.querySelectorAll('input[minlength]').forEach(i => i.removeAttribute('minlength'))); await nuevo.p.click('button.btn-p');
  ok((await hasta(() => nuevo.p.locator('.error').innerText())).includes('10 caracteres'), 'pide una clave larga');
  await nuevo.p.fill('input[name="clave"]', 'frase-larga-de-diego'); await nuevo.p.fill('input[name="repetida"]', 'frase-larga-de-diego'); await nuevo.p.click('button.btn-p'); await nuevo.p.waitForURL('**/tecnicos');
  ok(await nuevo.p.waitForSelector('.salir'), 'elige su clave y entra a su espacio');
  const otra = await abrir(enlace.replace(e.url, '')); await otra.p.fill('input[name="clave"]', 'otra-clave-larga'); await otra.p.fill('input[name="repetida"]', 'otra-clave-larga'); await otra.p.click('button.btn-p');
  ok((await hasta(() => otra.p.locator('.error').innerText())).includes('venció o ya se usó'), 'el enlace sirve una sola vez'); await otra.ctx.close();

  await p.keyboard.press('Escape'); await quieta(p);
  const filaDe = (x: string) => p.locator('#vista tbody tr', { hasText: x });
  await filaDe('Diego Pereyra').locator('select').selectOption({ label: 'Rocío' });
  ok(await hasta(async () => (await fila(`select c.full_name from profiles p join profiles c on c.id = p.coordinator_id where p.full_name = 'Diego Pereyra'`)).full_name === 'Rocío'), 'pasa un técnico de Matías a Rocío'); await quieta(p);
  await filaDe('Diego Pereyra').locator('[data-accion="cuentaActiva"]').click();
  ok(await hasta(async () => !(await fila(`select active from profiles where full_name = 'Diego Pereyra'`)).active), 'desactiva la cuenta'); await quieta(p);
  ok((await pedir(nuevo.p, '/api/datos?desde=0')).estado === 401, 'y quien estaba adentro queda afuera en el momento');
  await nuevo.p.goto(`${e.url}/tecnicos`); ok(new URL(nuevo.p.url()).pathname === '/', 'no puede volver a su espacio');
  await ingresar(nuevo.p, 'diego@ricser.example', 'frase-larga-de-diego'); ok((await hasta(() => nuevo.p.locator('.entrada-ingreso .error').innerText())).includes('desactivada'), 'ni ingresar'); await nuevo.ctx.close();
  await filaDe('Matías').first().locator('[data-accion="cuentaActiva"]').click();
  ok(await hasta(async () => (await p.locator('#toasts').innerText()).includes('a cargo')) && (await fila(`select active from profiles where full_name = 'Matías'`)).active, 'no deja desactivar a un coordinador con clientes a cargo');
  await p.locator('[data-accion="cuentaNueva"]').click(); await p.locator('#modal label:has(input[value="cliente"])').click(); await p.locator('#modal select[name="empresaId"]').selectOption({ label: 'Gráfica Del Plata' });
  await p.locator('#modal select[name="contactoId"]').selectOption({ label: 'Sofía Ledesma · Administración' }); await p.fill('#modal input[name="correo"]', 'sofia@delplata.example'); await p.locator('#modal form button.btn-p').click(); await p.waitForSelector('#modal .msg-previa');
  ok((await fila(`select count(*)::int n, count(profile_id)::int c from client_contacts where client_id = (select id from clients where name = 'Gráfica Del Plata')`)).c === 3, 'un tercer usuario para la misma empresa, enlazado a su contacto');
  ok(!errores.length, 'sin errores', errores);
  await ctx.close();
}],

['Recuperar la clave por mail', async () => {
  const { p, ctx } = await abrir('/recuperar');
  await p.fill('input[name="correo"]', 'nadie@ricser.example'); await p.click('button.btn-p'); const a = await hasta(() => p.locator('[role="status"]').innerText().catch(() => ''));
  await p.goto(e.url + '/recuperar'); await p.fill('input[name="correo"]', e.correo('nicolas')); await p.click('button.btn-p'); const c = await hasta(() => p.locator('[role="status"]').innerText().catch(() => ''));
  ok(a === c && a.includes('Si ese mail tiene una cuenta'), 'no dice si un mail tiene cuenta');
  const m = e.sb.correos.find(x => x.para === e.correo('nicolas'))!;
  ok(m && m.enlace.startsWith(`${e.url}/auth/confirmar?code=`), 'manda el enlace');
  await p.goto(m.enlace); await p.waitForURL('**/clave'); await p.fill('input[name="clave"]', 'nueva-clave-nicolas'); await p.fill('input[name="repetida"]', 'nueva-clave-nicolas'); await p.click('button.btn-p'); await p.waitForURL('**/clientes');
  ok(true, 'cambia la clave y entra'); await ctx.close();
  const v = await abrir('/'); await ingresar(v.p, 'nicolas'); ok((await hasta(() => v.p.locator('.entrada-ingreso .error').innerText())).includes('no coinciden'), 'la clave vieja ya no sirve'); await v.ctx.close();
}],

['Datos y Claude', async () => {
  const { p, ctx, errores } = await entrar('rocio');
  await ir(p, '/coordinacion/datos');
  ok((await texto(p)).includes('Revisión automática'), 'revisión automática de los datos');
  await p.waitForSelector('[data-accion="claudePedir"]');
  ok(await p.locator('input[type="password"]').count() === 0 && !/ejemplo/i.test(await texto(p)), 'sin código aparte ni ejemplos: alcanza con ser de Coordinación');
  await p.locator('[data-accion="claudePedir"][data-tarea="fallas"]').click();
  ok(await hasta(async () => (await texto(p)).includes('El damper se repite.')), 'muestra la respuesta');
  ok(await p.locator('.resultado .h-l a').count() >= 2, 'con enlaces al caso y al equipo reales');
  const { c, portador } = claude.pedidos[0], enviado = JSON.stringify(c.messages);
  ok(c.model === 'claude-opus-5-5' && portador === 'Bearer clave-de-mentira' && c.output_config.effort === 'high', 'pide el modelo previsto con la clave del servidor', [c.model, c.output_config]);
  const datos = (await filas(`select name v from clients union select legal_name from client_billing_entities union select full_name from client_contacts union select phone from client_contacts union select address from equipments union select serial from equipments`)).map(x => x.v).filter((x: string) => x && !x.includes('<'));
  ok(enviado.length > 2000 && datos.filter((x: string) => enviado.includes(x)).length === 0 && !/USD/.test(enviado), 'y no le manda nombres, teléfonos, direcciones, series ni precios', datos.filter((x: string) => enviado.includes(x)));
  ok(await hasta(() => fila(`select 1 from audit_logs where action = 'Consultó a Claude' and user_name = 'Rocío'`)), 'queda en el historial');
  ok(!errores.length, 'sin errores', errores);
  await ctx.close();
}],

['Varias personas a la vez', async () => {
  const [l, r] = await Promise.all([entrar('matias'), entrar('rocio')]);
  const eq = await filas(`select e.id, e.client_id, e.contact_id from equipments e where contact_id is not null limit 2`), antes = (await fila('select max(number) n from cases')).n;
  const crear = (v: Ventana, i: number) => pedir(v.p, '/api/accion', { accion: 'crearCaso', args: [{ tipo: 'visita', clienteId: eq[i % 2].client_id, contactoId: eq[i % 2].contact_id, equipoId: eq[i % 2].id, estadoEquipo: 'preventivo', descripcion: `paralelo ${i}`, canal: 'telefono' }, null] });
  const res = await Promise.all(Array.from({ length: 8 }, (_, i) => crear(i % 2 ? l : r, i))), num = res.map(x => x.j?.resultado?.caso?.numero).filter(Boolean).sort();
  ok(num.length === 8 && new Set(num).size === 8 && Number(num[7].slice(-4)) === Number(antes.slice(-4)) + 8, 'ocho altas juntas: números corridos, sin repetir ni saltear', [antes, num, res.filter(x => x.estado !== 200)]);
  const n = num[0], m = await Promise.all([pedir(l.p, '/api/accion', { accion: 'guardarCostos', args: [n, 10, 20, null] }), pedir(r.p, '/api/accion', { accion: 'cambiarPrioridad', args: [n, 'alta', null] }), pedir(l.p, '/api/accion', { accion: 'mensaje', args: [n, 'interno', 'a', null] }), pedir(r.p, '/api/accion', { accion: 'mensaje', args: [n, 'interno', 'b', null] })]);
  const c = await fila('select cost, price, urgency, (select count(*)::int from case_messages where case_number = number) as mensajes from cases where number = $1', [n]);
  ok(m.every(x => x.estado === 200) && Number(c.cost) === 10 && Number(c.price) === 20 && c.urgency === 'alta' && c.mensajes === 2, 'cuatro cambios cruzados en el mismo caso: no se pierde ninguno', [c, m.map(x => x.estado)]);
  await ir(l.p, `/coordinacion/casos/${n}`); await quieta(l.p); await ir(r.p, `/coordinacion/casos/${n}`); await quieta(r.p);
  await r.p.fill('form[data-form="mensajeCoord"] textarea', 'Estoy escribiendo esto');
  await pedir(l.p, '/api/accion', { accion: 'mensaje', args: [n, 'interno', 'Novedad de Matías', null] });
  await r.p.waitForTimeout(8500); await r.p.evaluate(() => window.dispatchEvent(new Event('focus')));
  ok(await hasta(async () => (await r.p.locator('.registro').innerText()).includes('Novedad de Matías')), 'lo que hace uno le aparece al otro sin recargar');
  ok(await r.p.inputValue('form[data-form="mensajeCoord"] textarea') === 'Estoy escribiendo esto', 'y no le borra lo que estaba escribiendo');
  await l.ctx.close(); await r.ctx.close();
}],

['Textos con trampa y pantallas en celular', async () => {
  const malo = '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>"\'`${1}';
  const a = await entrar('paula'), c = await fila(`select number from cases where client_id = (select client_id from profiles where full_name = 'Paula Medina') and status = 'nuevo' limit 1`);
  await pedir(a.p, '/api/accion', { accion: 'mensaje', args: [c.number, 'cliente', malo, null] });
  await pedir(a.p, '/api/accion', { accion: 'crearCaso', args: [{ tipo: 'visita', estadoEquipo: 'con-fallas', descripcion: malo }, null] });
  const l = await entrar('matias'), g = await fila(`select id from clients where name = 'Gráfica Del Plata'`);
  await pedir(l.p, '/api/accion', { accion: 'agregarContacto', args: [g.id, { nombre: malo, telefono: '223 555-0199', puesto: malo }, null] });
  await pedir(l.p, '/api/accion', { accion: 'agregarStock', args: [{ pieza: malo, modelos: malo, cantidad: 1, minimo: 2, ubicacion: malo, precio: 1 }, null] });
  const eq = await fila(`select id from equipments where serial = 'CP25-25-0112'`), ta = await fila(`select number from cases where type = 'taller' and status <> 'cerrado' limit 1`), ga = await fila(`select number from cases where factory_referred_at is not null limit 1`);
  const RUTAS: Record<string, string[]> = {
    matias: ['', '/casos', `/casos/${c.number}`, `/casos/${ta.number}`, `/casos/${ga.number}`, '/clientes', `/clientes/${g.id}`, `/equipos/${eq.id}`, '/envios', '/taller', '/taller/repuestos', '/consultas', '/comunicaciones', '/informes', '/datos', '/historial'].map(x => `/coordinacion${x}`),
    paula: ['', '/pedidos', `/pedidos/${c.number}`, '/equipos', `/equipos/${eq.id}`, '/facturacion', '/nuevo/repuesto', '/nuevo/remoto', '/nuevo/visita'].map(x => `/clientes${x}`),
    cristian: ['/tecnicos', `/tecnicos/visita/${(await fila(`select c.number from cases c join profiles p on p.id = c.technician_id where p.full_name = 'Cristian' order by c.number desc limit 1`)).number}`],
    leonardo: ['/tecnicos', `/tecnicos/taller/${(await fila(`select c.number from cases c join profiles p on p.id = c.technician_id where p.full_name = 'Leonardo' and c.type = 'taller' order by c.number desc limit 1`)).number}`],
    hancolor: ['/fabrica', `/fabrica/caso/${ga.number}`, '/fabrica/avisos'],
    alan: ['', '/tecnicos', '/coordinadores', '/coordinacion', '/supervision', `/casos/${c.number}`, '/usuarios', '/historial'].map(x => `/admin${x}`),
  };
  await a.ctx.close(); await l.ctx.close();
  for (const [u, rutas] of Object.entries(RUTAS)) {
    const v = await entrar(u, '/', 390, 844), anchas: string[] = [], vacias: string[] = [], borran: string[] = [];
    for (const r of rutas) {
      await ir(v.p, r); await v.p.waitForTimeout(140);
      if (await v.p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) anchas.push(r);
      const t = await texto(v.p); if (t.trim().length < 30) vacias.push(r); if (/\b(eliminar|borrar)\b/i.test(t.replace(/No se puede borrar|ni se borra|no se borran/g, ''))) borran.push(r);
      if (r === rutas[0] || /usuarios|casos\/CASO/.test(r)) await foto(v.p, `90-${u}-${r.split('/').filter(Boolean).slice(1).join('-') || 'inicio'}`, true);
    }
    ok(!anchas.length, `${u}: nada se sale de la pantalla del celular`, anchas); ok(!vacias.length, `${u}: ninguna pantalla vacía`, vacias); ok(!borran.length, `${u}: nada permite borrar`, borran);
    ok(!(await v.p.evaluate(() => (window as any).__xss)), `${u}: ningún texto se ejecuta`); ok(!v.errores.length, `${u}: sin errores en ${rutas.length} pantallas`, v.errores.slice(0, 4));
    await v.ctx.close();
  }
}],

['El portal real arranca sin clientes', async () => {
  const vacio = await levantar({ soloEquipo: true }), viejo = e; e = vacio;
  try {
    const cuantos = async (t: string) => (await fila(`select count(*)::int n from ${t}`)).n;
    ok(await cuantos('profiles') === 13 && await cuantos('clients') + await cuantos('cases') + await cuantos('equipments') + await cuantos('stock_items') === 0, 'solo el equipo y HanColor: sin clientes, casos, equipos ni depósito de ejemplo');
    const RUTAS: Record<string, string[]> = {
      matias: ['', '/casos', '/clientes', '/envios', '/taller', '/taller/repuestos', '/consultas', '/comunicaciones', '/informes', '/datos', '/historial'].map(x => `/coordinacion${x}`),
      cristian: ['/tecnicos'],
      hancolor: ['/fabrica', '/fabrica/avisos'],
      carolina: ['', '/tecnicos', '/coordinadores', '/coordinacion', '/supervision', '/usuarios', '/historial'].map(x => `/admin${x}`),
    };
    for (const [u, rutas] of Object.entries(RUTAS)) {
      const v = await entrar(u), raras: string[] = [], vacias: string[] = [];
      for (const r of rutas) {
        await ir(v.p, r); await v.p.waitForTimeout(140);
        const t = await texto(v.p), m = t.match(/.{0,40}(NaN|undefined|Infinity|\bnull\b|\[object).{0,40}/);
        if (m) raras.push(`${r}: ${m[0]}`);
        if (t.trim().length < 30) vacias.push(r);
        if (r === rutas[0]) await foto(v.p, `95-vacio-${u}`, true);
      }
      ok(!raras.length, `${u}: sin datos todavía, ninguna pantalla muestra NaN ni undefined`, raras);
      ok(!vacias.length, `${u}: ninguna pantalla en blanco`, vacias);
      ok(!v.errores.length, `${u}: sin errores en ${rutas.length} pantallas`, v.errores.slice(0, 4));
      await v.ctx.close();
    }
    /* El Administrador da acceso al primer cliente. Como no hay ninguna empresa, la carga ahí mismo */
    const c = await entrar('carolina', '/admin/usuarios'); await c.p.locator('[data-accion="cuentaNueva"]').click(); await c.p.locator('#modal label:has(input[value="cliente"])').click();
    const en = (n: string, v: string) => c.p.fill(`#modal input[name="${n}"]`, v), crear = () => c.p.locator('#modal form button.btn-p').click();
    await en('empresaNombre', 'Imprenta Central'); await en('localidad', 'Junín'); await en('cuit', '30-00000031-0'); await c.p.locator('#modal select[name="coordinadorId"]').selectOption({ label: 'Rocío' });
    await en('nombre', 'Ana Suárez'); await en('correo', 'cristian@ricser.example'); await en('telefono', '236 455-5010'); await crear();
    ok(await hasta(async () => (await c.p.locator('#modal .error').innerText()).includes('Ya hay una cuenta')) && await cuantos('clients') === 0, 'si el mail ya tiene cuenta, avisa y no carga la empresa'); await foto(c.p, '96-empresa-nueva');
    await en('correo', 'ana@central.example'); await crear(); await c.p.waitForSelector('#modal .msg-previa');
    const ana = await fila(`select c.name, c.locality, j.full_name as coordinador, k.full_name as contacto, p.role, (select count(*)::int from client_billing_entities b where b.client_id = c.id) as razones,
      (select user_name || ' · ' || user_role from audit_logs where action = 'Creó el cliente') as quien from clients c join profiles j on j.id = c.coordinator_id join client_contacts k on k.client_id = c.id join profiles p on p.id = k.profile_id`);
    ok(['Imprenta Central', 'Junín', 'Rocío', 'Ana Suárez', 'cliente', 1, 'Carolina · Administrador'].every((x, i) => Object.values(ana ?? {})[i] === x), 'empresa, coordinador, CUIT, contacto y cuenta quedan enlazados, firmados por Carolina', ana);
    ok(!c.errores.length, 'sin errores', c.errores); await c.ctx.close();
    /* El primer cliente y el primer caso de la base */
    const { p, ctx, errores } = await entrar('matias'), anio = new Date().toLocaleString('sv', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 4);
    const r1 = await pedir(p, '/api/accion', { accion: 'crearCliente', args: [{ nombre: 'Primer Cliente', contacto: 'Ana Prueba', telefono: '011 5555-0101', localidad: 'Junín' }, null] });
    const cl = await fila('select c.id, k.id as contacto from clients c join client_contacts k on k.client_id = c.id');
    const r2 = await pedir(p, '/api/accion', { accion: 'crearCaso', args: [{ tipo: 'insumos', canal: 'telefono', clienteId: cl?.id, contactoId: cl?.contacto, items: [{ descripcion: 'Tinta negra', cantidad: 2 }] }, null] });
    ok((await fila('select number from cases'))?.number === `CASO-${anio}-0001`, 'el primer caso lleva el número 0001', [r1.estado, r2.estado, r2.j]);
    await p.goto(`${e.url}/coordinacion/casos`); await p.waitForSelector('.salir'); // se creó por la API: la pantalla lo trae al abrirse
    ok(await hasta(async () => (await texto(p)).includes(`CASO-${anio}-0001`)), 'y aparece en Coordinación');
    /* Llama alguien que no está cargado: cliente, equipo y visita con turno, de una sola vez */
    const poner = (n: string, v: string) => p.fill(`#modal input[name="${n}"]`, v);
    await p.locator('#buscar-global').click(); await p.fill('#q-global', 'Rotulos del Sur'); await p.locator('#modal [data-accion="altaCliente"]').click();
    await poner('contacto', 'Marta Ruiz'); await poner('telefono', '236 555-0177'); await poner('localidad', 'Junín'); await p.locator('#modal form button.btn-p').click(); await p.waitForSelector('#modal form[data-form="altaCaso"]');
    await poner('eqModelo', 'Equipo de prueba'); await poner('eqSerie', 'SUR-001'); await poner('eqDireccion', 'Calle 1 100'); await p.locator('#modal label:has(input[value="con-fallas"])').click(); await p.fill('#modal textarea[name="descripcion"]', 'No enciende.');
    await elegir(p, '#modal select[name="tecnico"]', 'Ian'); await poner('turno', enDias(2)); await p.locator('#modal form button.btn-p').click();
    const sur = await hasta(() => fila(`select c.status, k.name, p.full_name from cases c join equipments q on q.id = c.equipment_id join clients k on k.id = c.client_id left join profiles p on p.id = c.technician_id where q.serial = 'SUR-001' and c.status = 'asignada'`));
    ok(sur && sur.name === 'Rotulos del Sur' && sur.full_name === 'Ian', 'cliente, equipo y visita asignada en una sola carga', sur ?? await p.locator('#modal').innerText());
    ok(!errores.length, 'sin errores', errores); await ctx.close();
    const errs = vacio.registro.join('').split('\n').filter(x => /^\s*(⨯|Error|TypeError)|\[(acción|api)\]/.test(x));
    ok(!errs.length, 'el servidor no registró errores', errs.slice(0, 5));
  } finally { e = viejo; await vacio.cerrar(); }
}],
];

try {
  await new Promise<void>(x => claude.servidor.listen(0, '127.0.0.1', x)); claude.url = `http://127.0.0.1:${(claude.servidor.address() as { port: number }).port}`;
  e = await levantar({ env: { ANTHROPIC_API_KEY: 'clave-de-mentira', ANTHROPIC_BASE_URL: claude.url } }); b = await chromium.launch({ channel: 'chrome', headless: true });
  for (const [nombre, f] of PARTES) {
    if (!corre(nombre)) continue;
    parte(nombre);
    try { await f(); } catch (x) { fail++; console.log('  FALLA', nombre, '→', (x as Error).message.split('\n').slice(0, 4).join(' | ')); }
    if (process.env.UNA && fail) break;
  }
  if (corre('La sesión se renueva sola')) {
    parte('La sesión se renueva sola');
    const corta = await levantar({ vence: 96 }), viejo = e; e = corta; // la biblioteca renueva cuando faltan 90 segundos
    try {
      const v = await entrar('matias'), token = async () => (await v.ctx.cookies()).filter(c => c.name.startsWith('sb-')).map(c => c.value).join(''), antes = await token();
      await v.p.waitForTimeout(7500);
      const varias = await Promise.all(Array.from({ length: 5 }, () => pedir(v.p, '/api/datos?desde=0')));
      ok(varias.every(x => x.estado === 200) && await token() !== antes, 'el token se cambia por uno nuevo sin que la persona lo note, aun con varios pedidos a la vez', varias.map(x => x.estado));
      await v.p.waitForTimeout(7000); await v.p.reload(); ok(await v.p.waitForSelector('.salir'), 'también al recargar');
      ok((await v.ctx.cookies()).filter(c => c.name.startsWith('sb-')).every(c => c.httpOnly), 'y sigue en cookies httpOnly'); await v.ctx.close();
    } finally { e = viejo; await corta.cerrar(); }
  }
  const errores = e.registro.join('').split('\n').filter(x => /^\s*(⨯|Error|TypeError)|\[(acción|api)\]/.test(x));
  ok(!errores.length, 'el servidor no registró errores', errores.slice(0, 5));
} catch (x) { fail++; console.error(x); } finally { await b?.close(); await e?.cerrar(); }
console.log(`\n${pass} correctas, ${fail} con falla`);
process.exit(fail ? 1 : 0);
