/* Pruebas de la base: permisos, privacidad, historial y números. Corren contra un Postgres real con las mismas migraciones
   que se aplican en Supabase, haciéndose pasar por cada rol. La mayoría intenta hacer algo que NO se tiene que poder. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { PGlite } from '@electric-sql/pglite';
import { createClient } from '@supabase/supabase-js';
import { como, crearBase, type Identidad } from './local/base.ts';
import { CLAVES, servirSupabase, type Supabase } from './local/servidor.ts';
import { CUENTAS, EQUIPO } from '../scripts/semilla.ts';
import { correoDe, sembrar } from '../scripts/seed.ts';
import { armarDb, type Fila } from '../servidor/traductor.ts';
import { crearReglas } from '../portal/reglas.js';
import { U } from '../portal/util.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
let db: PGlite, sb: Supabase, carpeta: string;
const id: Record<string, string> = {};
const persona = (u: string): Identidad => ({ rol: 'authenticated', id: id[u] });
const ANONIMO: Identidad = { rol: 'anon' }, SERVIDOR: Identidad = { rol: 'service_role' };
const uno = async (sql: string, a: any[] = []) => (await db.query<any>(sql, a)).rows[0];
const llamar = (quien: Identidad, sql: string, a: any[] = []) => como(db, quien, async tx => (await tx.query<any>(sql, a)).rows);
const funcion = async (quien: Identidad, f: string, a: any[] = []) => (await llamar(quien, `select public.${f}(${a.map((_, i) => `$${i + 1}`).join(',')}) as r`, a))[0].r;
const rechaza = (p: Promise<unknown>, motivo: RegExp, que: string) => assert.rejects(p, (e: any) => { assert.match(`${e.code} ${e.message}`, motivo, `${que}: ${e.message}`); return true; }, que);
const aplicar = (u: string, cambios: object) => funcion(SERVIDOR, 'aplicar_cambios', [id[u], JSON.stringify(cambios)]);
const TABLAS = ['clients', 'profiles', 'client_contacts', 'client_billing_entities', 'equipments', 'equipment_charges', 'cases', 'case_events', 'case_messages', 'case_observations', 'case_attachments', 'communications', 'notifications', 'after_hours_inquiries', 'stock_items', 'stock_orders', 'counters', 'upload_tickets', 'audit_logs', 'rate_limits', 'tech_questions', 'tech_answers'];
const DEL_SERVIDOR = ['counters', 'upload_tickets', 'rate_limits'];

before(async () => {
  carpeta = await mkdtemp(join(tmpdir(), 'ricser-base-'));
  db = await crearBase();
  sb = await servirSupabase(db, { carpeta });
  await sembrar(createClient(sb.url, CLAVES.servidor, { auth: { persistSession: false } }), { clave: 'una-clave-cualquiera', ejemplos: true });
  for (const c of CUENTAS) id[c.usuario] = (await uno('select id from profiles where email = $1', [correoDe(c.usuario)])).id;
});
after(async () => { await sb.cerrar(); await db.close(); await rm(carpeta, { recursive: true, force: true }); });

describe('Permisos sobre las tablas', () => {
  test('todas las tablas tienen RLS y no hay ninguna política para escribir ni borrar', async () => {
    const t = (await db.query<any>(`select relname, relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where nspname = 'public' and relkind = 'r' order by 1`)).rows;
    assert.deepEqual(t.map(x => x.relname).sort(), [...TABLAS].sort());
    assert.ok(t.every(x => x.relrowsecurity));
    assert.deepEqual((await db.query<any>(`select cmd, count(*)::int n from pg_policies where schemaname = 'public' group by 1`)).rows.map(x => x.cmd), ['SELECT']);
  });
  test('sin iniciar sesión no se lee ninguna tabla ni se llama ninguna función', async () => {
    for (const t of TABLAS) await rechaza(llamar(ANONIMO, `select * from public.${t}`), /42501/, t);
    for (const f of ['mi_sesion()', 'portal_ricser()', 'portal_cliente()', 'portal_tecnico()', 'portal_fabrica()', `informe_gestion('2026-11')`, `seguimiento_publico('CASO-2026-0001')`, `contexto_accion('{}')`, `permitir('x', 1, 1)`]) await rechaza(llamar(ANONIMO, `select public.${f}`), /42501/, f);
  });
  for (const u of ['paula', 'cristian', 'hancolor']) test(`${u} no lee ninguna tabla directo (solo su propio perfil)`, async () => {
    for (const t of TABLAS) {
      if (DEL_SERVIDOR.includes(t)) { await rechaza(llamar(persona(u), `select * from public.${t}`), /42501/, t); continue; }
      const filas = await llamar(persona(u), `select * from public.${t}`);
      assert.equal(filas.length, t === 'profiles' ? 1 : 0, `${u} ve ${filas.length} filas de ${t}`);
    }
    assert.equal((await llamar(persona(u), 'select id from profiles'))[0].id, id[u]);
  });
  test('nadie escribe ni borra directo, ni siquiera Coordinación o el Administrador', async () => {
    for (const u of ['matias', 'alan', 'cristian', 'paula', 'hancolor']) for (const t of TABLAS) {
      await rechaza(llamar(persona(u), `insert into public.${t} default values`), /42501/, `${u} inserta en ${t}`);
      await rechaza(llamar(persona(u), `delete from public.${t}`), /42501/, `${u} borra ${t}`);
    }
    await rechaza(llamar(persona('matias'), `update cases set status = 'cerrado'`), /42501/, 'update');
    await rechaza(llamar(persona('paula'), `update profiles set role = 'admin_general' where id = '${id.paula}'`), /42501/, 'cambiarse el rol');
  });
  test('las funciones del servidor no se pueden llamar con la sesión de un usuario', async () => {
    for (const f of [`aplicar_cambios('${id.matias}', '{}')`, `contexto_accion('{}')`, `guardar_cuenta('${id.alan}', '${id.paula}', '{}')`, `pedir_subida('${id.matias}', 'a', 'foto', 'image/jpeg', 1, 'jpg')`, `anotar_envio('${id.matias}', 'enviado')`, `permitir('x', 1, 1)`])
      for (const u of ['paula', 'matias', 'alan']) await rechaza(llamar(persona(u), `select public.${f}`), /42501/, `${u}: ${f}`);
  });
  test('cada lectura es de su rol: pedir la de otro no trae nada', async () => {
    assert.equal(await funcion(persona('paula'), 'portal_tecnico'), null);
    assert.equal(await funcion(persona('cristian'), 'portal_cliente'), null);
    for (const u of ['paula', 'cristian', 'hancolor']) { const r = await funcion(persona(u), 'portal_ricser'); assert.deepEqual([r.cases, r.clients, r.equipments, r.audit_logs], [[], [], [], []], u); }
    for (const u of ['paula', 'cristian', 'matias', 'alan']) assert.deepEqual((await funcion(persona(u), 'portal_fabrica')).factory_cases, [], u);
  });
  test('los informes son solo del Administrador General', async () => {
    for (const u of ['matias', 'rocio', 'cristian', 'paula', 'hancolor']) await rechaza(funcion(persona(u), 'informe_gestion', ['2026-11']), /42501.*Administrador General/, u);
    for (const u of ['alan', 'edgar', 'carolina']) assert.equal((await funcion(persona(u), 'informe_gestion', ['2026-11'])).mes, '2026-11', u);
  });
});

describe('Privacidad de HanColor', () => {
  let datos: string[] = [];
  before(async () => {
    const f = async (sql: string) => (await db.query<any>(sql)).rows.map(x => String(Object.values(x)[0]));
    datos = [...await f('select name from clients'), ...await f('select legal_name from client_billing_entities'), ...await f('select cuit from client_billing_entities'), ...await f('select full_name from client_contacts'), ...await f('select phone from client_contacts'),
      ...await f(`select email from client_contacts where email <> ''`), ...await f('select address from equipments'), ...await f('select locality from equipments'), ...await f(`select full_name from profiles where role in ('coordinacion', 'tecnico')`)].filter(Boolean);
  });
  test('lo que viaja a la fábrica no tiene ningún dato del cliente, de Ricser ni de plata', async () => {
    const r = await funcion(persona('hancolor'), 'portal_fabrica'), todo = JSON.stringify(r);
    assert.ok(r.factory_cases.length >= 4 && r.factory_attachments.length >= 2 && r.factory_mails.length >= 1);
    assert.deepEqual(datos.filter(x => todo.includes(x)), []);
    assert.doesNotMatch(todo, /cost|price|precio|USD|client_id|billing|contact|address|locality|coordinator|technician/i);
    assert.deepEqual(Object.keys(r.factory_cases[0]).sort(), ['batch', 'carrier', 'case_number', 'dispatched_at', 'eta', 'model', 'photo_key', 'piece', 'received_at', 'referred_at', 'resolution', 'responded_at', 'response', 'serial', 'status', 'technical_description', 'waybill']);
  });
  test('solo ve casos de garantía que le enviaron', async () => {
    const r = await funcion(persona('hancolor'), 'portal_fabrica'), n = (await uno('select count(*)::int n from cases where factory_referred_at is not null')).n;
    assert.equal(r.factory_cases.length, n);
    assert.ok(n < (await uno('select count(*)::int n from cases')).n);
  });
  test('la evidencia viaja con nombre neutro y los PDF no se comparten nunca', async () => {
    const r = await funcion(persona('hancolor'), 'portal_fabrica');
    assert.ok(r.factory_attachments.every((a: any) => /^CASO-\d{4}-\d{4}_evidencia-\d+\.(jpg|mp4)$/.test(a.name)));
    await assert.rejects(db.query(`update case_attachments set kind = 'pdf' where visible_to_factory`), /no se puede cambiar|pdf_nunca/);
  });
  test('la base rechaza un texto para HanColor con datos del cliente, aunque lo mande el servidor', async () => {
    const n = (await uno(`select number from cases where status = 'fabrica'`)).number;
    for (const texto of ['Hablar con Paula Medina', 'La máquina está en Av. Champagnat 2150', 'Es de GRAFICA del plata', 'CUIT 30000000110'])
      await rechaza(aplicar('matias', { insertar: [{ tabla: 'case_messages', fila: { case_number: n, channel: 'fabrica', body: texto } }] }), /HanColor no puede ver/, texto);
  });
});

describe('Cada cliente ve solo su empresa', () => {
  test('Paula y Javier ven lo mismo; Nicolás, otra cosa', async () => {
    const [p, j, n] = await Promise.all(['paula', 'javier', 'nicolas'].map(u => funcion(persona(u), 'portal_cliente')));
    assert.deepEqual(p.cases.map((c: any) => c.number), j.cases.map((c: any) => c.number));
    assert.equal(p.clients[0].name, 'Gráfica Del Plata');
    assert.equal(n.clients[0].name, 'Estampados Litoral');
    assert.deepEqual(p.cases.filter((c: any) => n.cases.some((x: any) => x.number === c.number)), []);
    assert.doesNotMatch(JSON.stringify(p), /Estampados|Litoral S|Nicolás|DUV6|DTG2/);
    assert.equal(p.client_billing_entities.length, 2, 'doble facturación');
  });
  test('no le llegan costos, notas internas, prioridad, coordinador, códigos ni pasos con la fábrica', async () => {
    for (const u of ['paula', 'nicolas']) {
      const r = await funcion(persona(u), 'portal_cliente'), todo = JSON.stringify(r);
      assert.doesNotMatch(todo, /"cost"|"price"|urgency|importance|coordinator|crm_class|"note"|activation_codes|installation_data|factory|HanColor|"status":"(rechazado|fabrica|aprobado|revision)"|interno|diagnostico|"monto"|reminder/i, u);
      assert.ok(r.cases.filter((c: any) => c.type === 'repuesto').every((c: any) => ['nuevo', 'despachado', 'recibido', 'cerrado'].includes(c.status)));
    }
  });
  test('un repuesto muestra solo tres pasos: aceptado, despacho y recorrido', async () => {
    const r = await funcion(persona('paula'), 'portal_cliente'), S = crearReglas(armarDb(r)) as any;
    for (const c of S.db.casos.filter((x: any) => x.tipo === 'repuesto' && x.estado !== 'cerrado')) assert.match(S.vistaCliente(c).pasos.join('|'), /^Aceptado\|Despacho\|Recorrido hasta /);
  });
});

describe('Cada técnico ve solo sus visitas', () => {
  test('Cristian no ve las visitas de los técnicos de Rocío y no le llegan costos ni facturación', async () => {
    const r = await funcion(persona('cristian'), 'portal_tecnico'), mias = r.cases.filter((c: any) => c.technician_id), todo = JSON.stringify(r);
    assert.ok(mias.length >= 4 && mias.every((c: any) => c.technician_id === id.cristian && ['visita', 'remoto'].includes(c.type)));
    assert.doesNotMatch(todo, /Estampados|Marcos|Mariano|"cost"|"price"|billing|cuit|factory_|presupuesto/i);
    assert.doesNotMatch(todo, /\bIan\b/);
    assert.ok(r.equipments.every((e: any) => e.activation_codes.length && e.installation_data.electrico), 'códigos y datos de instalación');
  });
});

describe('El técnico y su banco del taller', () => {
  test('ve los equipos del taller a su cargo, sin presupuesto ni precios, y no los de otro', async () => {
    const r = await funcion(persona('leonardo'), 'portal_tecnico'), t = r.cases.find((c: any) => c.type === 'taller' && c.technician_id === id.leonardo);
    assert.ok(t && typeof t.workshop.ubicacion === 'string' && t.workshop.repuestos.length > 0, 'su equipo, dónde está y los repuestos');
    assert.doesNotMatch(JSON.stringify(r), /presupuestos|unitario|"precio"|"price"|"cost"|"lineas"|vigente/i);
    const ajeno = await uno(`select number from cases where type = 'taller' and status <> 'cerrado' and technician_id = $1`, [id.marcos]);
    assert.ok(!r.cases.some((c: any) => c.number === ajeno.number), 'el de otro técnico no le llega');
  });
  test('anota en su equipo, pero no en el de otro ni en los datos del taller', async () => {
    const PERMISO = /42501.*no tiene permiso/;
    const mio = await uno(`select number, version from cases where type = 'taller' and status <> 'cerrado' and technician_id = $1`, [id.leonardo]), ajeno = await uno(`select number from cases where type = 'taller' and status <> 'cerrado' and technician_id = $1`, [id.marcos]);
    await aplicar('leonardo', { insertar: [{ tabla: 'case_observations', fila: { case_number: mio.number, body: 'Fuente revisada' } }] });
    assert.equal((await uno('select author_name from case_observations where case_number = $1 and body = $2', [mio.number, 'Fuente revisada'])).author_name, 'Leonardo');
    await rechaza(aplicar('leonardo', { insertar: [{ tabla: 'case_observations', fila: { case_number: ajeno.number, body: 'x' } }] }), PERMISO, 'equipo de otro técnico');
    await rechaza(aplicar('leonardo', { actualizar: [{ tabla: 'cases', id: mio.number, version: mio.version, fila: { workshop: {} } }] }), PERMISO, 'datos del taller');
  });
});

describe('Lo nuevo del técnico: cierre, garantía, fotos y consultas', () => {
  const PERMISO = /42501.*no tiene permiso/;
  test('del taller solo puede tocar su cierre técnico', async () => {
    const c = await uno(`select number, version, workshop from cases where type = 'taller' and status <> 'cerrado' and technician_id = $1`, [id.leonardo]);
    await rechaza(aplicar('leonardo', { actualizar: [{ tabla: 'cases', id: c.number, version: c.version, fila: { workshop: { ...c.workshop, ubicacion: 'Mi casa' } } }] }), PERMISO, 'cambiar dónde está');
    await aplicar('leonardo', { actualizar: [{ tabla: 'cases', id: c.number, version: c.version, fila: { workshop: { ...c.workshop, cierreTecnico: { quien: 'Leonardo', resumen: 'Listo' } } } }] });
    assert.equal((await uno('select workshop -> \'cierreTecnico\' ->> \'resumen\' as r from cases where number = $1', [c.number])).r, 'Listo');
  });
  test('la evidencia y el mail a HanColor solo salen de su reporte de garantía', async () => {
    const v = await uno(`select number from cases where type = 'visita' and technician_id = $1 limit 1`, [id.cristian]);
    await rechaza(aplicar('cristian', { insertar: [{ tabla: 'communications', fila: { channel: 'mail', audience: 'fabrica', recipient: 'x@hancolor.example', subject: 'x', body: 'x', case_number: v.number } }] }), PERMISO, 'mail desde una visita');
    await rechaza(aplicar('cristian', { insertar: [{ tabla: 'cases', fila: { type: 'visita', channel: 'tecnico', status: 'fabrica', client_id: (await uno('select client_id from cases where number = $1', [v.number])).client_id, origin_case: v.number } }] }), PERMISO, 'otro tipo de caso');
  });
  test('consultas entre técnicos: firma la base, nadie más escribe y las respuestas no se cambian', async () => {
    await aplicar('cristian', { insertar: [{ tabla: 'tech_questions', fila: { body: '¿Alguien cambió un damper del DTF?', author_name: 'Otro nombre', equipment_model: 'DTF UV 60 cm' } }] });
    const q = await uno(`select id, version, author_name, author_id from tech_questions where body like '¿Alguien cambió%'`);
    assert.deepEqual([q.author_name, q.author_id], ['Cristian', id.cristian], 'la firma la pone la base');
    const ajeno = await uno(`select number from cases where type = 'visita' and technician_id = $1 limit 1`, [id.ian]);
    await rechaza(aplicar('cristian', { insertar: [{ tabla: 'tech_questions', fila: { body: 'x', case_number: ajeno.number } }] }), PERMISO, 'compartir un caso que no es suyo');
    for (const u of ['paula', 'hancolor']) await rechaza(aplicar(u, { insertar: [{ tabla: 'tech_questions', fila: { body: 'x' } }] }), PERMISO, u);
    await aplicar('ian', { insertar: [{ tabla: 'tech_answers', fila: { question_id: q.id, body: 'Sí: revisá la presión antes.' } }] });
    const a = await uno('select id, version, author_name from tech_answers where question_id = $1', [q.id]);
    assert.equal(a.author_name, 'Ian');
    await assert.rejects(aplicar('ian', { actualizar: [{ tabla: 'tech_answers', id: a.id, version: a.version, fila: { body: 'otra cosa' } }] }), 'una respuesta no se reescribe');
    await rechaza(aplicar('ian', { actualizar: [{ tabla: 'tech_questions', id: q.id, version: q.version, fila: { solved: true } }] }), PERMISO, 'solo quien preguntó la cierra');
    await aplicar('cristian', { actualizar: [{ tabla: 'tech_questions', id: q.id, version: q.version, fila: { solved: true } }] });
    const r = await funcion(persona('ian'), 'portal_tecnico');
    assert.ok(r.tech_questions.some((x: any) => x.id === q.id && x.solved) && r.tech_answers.some((x: any) => x.question_id === q.id), 'todos los técnicos la leen');
    for (const u of ['paula', 'hancolor']) assert.equal((await llamar(persona(u), 'select * from tech_questions')).length, 0, u);
  });
});

describe('Pedidos de repuestos a HanColor', () => {
  const PERMISO = /42501.*no tiene permiso/;
  test('HanColor ve sus pedidos sin precios ni el caso, y solo los despacha', async () => {
    const f = await funcion(persona('hancolor'), 'portal_fabrica'), o = f.factory_orders[0];
    assert.ok(o, 've el pedido a HanColor');
    assert.deepEqual(Object.keys(o).sort(), ['carrier', 'created_at', 'dispatched_at', 'eta', 'id', 'models', 'part', 'quantity', 'received_at', 'status', 'waybill']);
    for (const u of ['cristian', 'paula']) assert.equal((await llamar(persona(u), 'select * from public.factory_orders')).length, 0, u);
    const p = await uno('select id, version from stock_orders where id = $1', [o.id]);
    await rechaza(aplicar('hancolor', { actualizar: [{ tabla: 'stock_orders', id: p.id, version: p.version, fila: { quantity: 99 } }] }), PERMISO, 'la cantidad');
    await rechaza(aplicar('hancolor', { actualizar: [{ tabla: 'stock_orders', id: p.id, version: p.version, fila: { status: 'recibido' } }] }), PERMISO, 'marcarlo recibido');
    await aplicar('hancolor', { actualizar: [{ tabla: 'stock_orders', id: p.id, version: p.version, fila: { status: 'despachado', waybill: 'AWB 1', carrier: 'Courier' } }] });
    assert.equal((await uno('select status from stock_orders where id = $1', [p.id])).status, 'despachado');
  });
});

describe('El servidor tampoco puede pasarse: la base revisa rol y alcance', () => {
  const PERMISO = /42501.*no tiene permiso/;
  test('un cliente no toca casos de otra empresa ni cambia estados', async () => {
    const ajeno = (await uno(`select number from cases where client_id = (select client_id from profiles where id = $1) limit 1`, [id.nicolas])).number, propio = await uno(`select number, version from cases where client_id = (select client_id from profiles where id = $1) and status <> 'cerrado' limit 1`, [id.paula]);
    await rechaza(aplicar('paula', { insertar: [{ tabla: 'case_messages', fila: { case_number: ajeno, channel: 'cliente', body: 'hola' } }] }), PERMISO, 'mensaje en caso ajeno');
    await rechaza(aplicar('paula', { insertar: [{ tabla: 'case_messages', fila: { case_number: propio.number, channel: 'interno', body: 'hola' } }] }), PERMISO, 'nota interna');
    await rechaza(aplicar('paula', { actualizar: [{ tabla: 'cases', id: propio.number, version: propio.version, fila: { price: 0 } }] }), PERMISO, 'precio');
    const e = await uno(`select id, version from equipments where client_id = (select client_id from profiles where id = $1) limit 1`, [id.paula]);
    await rechaza(aplicar('paula', { actualizar: [{ tabla: 'equipments', id: e.id, version: e.version, fila: { warranty_until: '2099-01-01' } }] }), PERMISO, 'garantía');
    await rechaza(aplicar('paula', { insertar: [{ tabla: 'clients', fila: { name: 'x' } }] }), PERMISO, 'empresa');
  });
  test('un técnico no toca casos que no son suyos ni datos del caso', async () => {
    const ajena = await uno(`select number, version from cases where technician_id = $1 and status = 'asignada'`, [id.ian]), mia = await uno(`select number, version from cases where technician_id = $1 and status = 'asignada'`, [id.cristian]);
    await rechaza(aplicar('cristian', { actualizar: [{ tabla: 'cases', id: ajena.number, version: ajena.version, fila: { status: 'en_sitio' } }] }), PERMISO, 'visita ajena');
    await rechaza(aplicar('cristian', { actualizar: [{ tabla: 'cases', id: mia.number, version: mia.version, fila: { technician_id: id.ian } }] }), PERMISO, 'reasignar');
  });
  test('HanColor solo toca reclamos que le enviaron, y solo su parte', async () => {
    const visita = await uno(`select number, version from cases where type = 'visita' limit 1`), g = await uno(`select number, version from cases where status = 'fabrica'`);
    await rechaza(aplicar('hancolor', { actualizar: [{ tabla: 'cases', id: visita.number, version: visita.version, fila: { status: 'cerrado' } }] }), PERMISO, 'visita');
    await rechaza(aplicar('hancolor', { actualizar: [{ tabla: 'cases', id: g.number, version: g.version, fila: { cost: 1 } }] }), PERMISO, 'costo');
    await rechaza(aplicar('hancolor', { insertar: [{ tabla: 'case_messages', fila: { case_number: g.number, channel: 'cliente', body: 'hola' } }] }), PERMISO, 'escribirle al cliente');
  });
  test('el Administrador General mira, no modifica casos', async () => rechaza(aplicar('alan', { insertar: [{ tabla: 'stock_items', fila: { part: 'x' } }] }), PERMISO, 'admin'));
  test('el Administrador General puede cargar la empresa de un cliente nuevo, y nada más', async () => {
    const cl = await uno('select id, version from clients limit 1');
    await rechaza(aplicar('alan', { actualizar: [{ tabla: 'clients', id: cl.id, version: cl.version, fila: { crm_class: 'prioridad' } }] }), PERMISO, 'cambiar una empresa');
    await rechaza(aplicar('alan', { insertar: [{ tabla: 'client_contacts', fila: { client_id: cl.id, full_name: 'x', profile_id: id.paula } }] }), PERMISO, 'enlazar una cuenta por otro lado');
    await rechaza(aplicar('alan', { insertar: [{ tabla: 'clients', fila: { name: 'A cargo de un técnico', coordinator_id: id.cristian } }] }), PERMISO, 'a cargo de alguien que no coordina');
    await aplicar('alan', { insertar: [{ tabla: 'clients', fila: { name: 'Empresa del Administrador', coordinator_id: id.rocio } }], acciones: [{ accion: 'Creó el cliente', detalle: 'Empresa del Administrador' }] });
    assert.deepEqual(await uno(`select user_name, user_role from audit_logs where source = 'accion' and detail = 'Empresa del Administrador'`), { user_name: 'Alan', user_role: 'Administrador' });
  });
  test('Coordinación no da cuentas de acceso', async () => {
    const k = await uno('select id, version from client_contacts where profile_id is null');
    await rechaza(aplicar('matias', { actualizar: [{ tabla: 'client_contacts', id: k.id, version: k.version, fila: { profile_id: id.matias } }] }), PERMISO, 'enlazar cuenta');
    await rechaza(funcion(SERVIDOR, 'guardar_cuenta', [id.matias, id.paula, JSON.stringify({ active: false })]), /42501.*Administrador General/, 'guardar_cuenta');
  });
  test('un archivo que nadie subió no se puede agregar', async () => {
    const n = (await uno(`select number from cases where status = 'nuevo' and client_id = (select client_id from profiles where id = $1)`, [id.paula])).number;
    await rechaza(aplicar('matias', { insertar: [{ tabla: 'case_attachments', fila: { case_number: n, name: 'x.jpg', kind: 'foto', storage_path: 'casos/inventado.jpg' } }] }), /no terminó de subirse/, 'ruta inventada');
  });
  test('la firma la pone la base: nadie escribe en nombre de otro', async () => {
    const n = (await uno(`select number from cases where status = 'asignada' and technician_id = $1`, [id.cristian])).number;
    await aplicar('matias', { insertar: [{ tabla: 'case_messages', fila: { case_number: n, channel: 'interno', body: 'Nota de prueba', author_name: 'Rocío', author_id: id.rocio } }] });
    assert.deepEqual(await uno(`select author_name, author_role, author_id from case_messages where body = 'Nota de prueba'`), { author_name: 'Matías', author_role: 'Coordinación', author_id: id.matias });
  });
});

describe('Historial inalterable', () => {
  test('cada cambio guarda quién, qué, el antes y el después', async () => {
    const c = await uno(`select number, version, urgency from cases where status = 'asignada' and technician_id = $1`, [id.ian]);
    await aplicar('rocio', { actualizar: [{ tabla: 'cases', id: c.number, version: c.version, fila: { urgency: 'alta' } }], acciones: [{ accion: 'Cambió la prioridad', detalle: 'Baja → Alta', caso: c.number }] });
    const [dato, accion] = [await uno(`select * from audit_logs where source = 'automatico' order by id desc limit 1`), await uno(`select * from audit_logs where source = 'accion' order by id desc limit 1`)];
    assert.equal(dato.user_name, 'Rocío'); assert.equal(dato.user_id, id.rocio); assert.equal(dato.action, 'edicion'); assert.equal(dato.case_number, c.number);
    assert.equal(dato.old_data.urgency, c.urgency); assert.equal(dato.new_data.urgency, 'alta');
    assert.equal(accion.action, 'Cambió la prioridad');
  });
  test('no se puede borrar, vaciar ni reescribir: ni con la clave del servidor ni siendo dueño de la base', async () => {
    for (const t of ['cases', 'case_messages', 'case_attachments', 'audit_logs', 'clients', 'equipments', 'profiles']) {
      await rechaza(llamar(SERVIDOR, `delete from ${t}`), /42501/, `servidor borra ${t}`);
      await assert.rejects(db.query(`delete from ${t}`), /no se borra nada/, `dueño borra ${t}`);
      await assert.rejects(db.query(`truncate ${t} cascade`), /no se borra nada/, `dueño vacía ${t}`);
    }
    await rechaza(llamar(SERVIDOR, `update audit_logs set detail = 'x'`), /42501/, 'servidor reescribe el historial');
    for (const t of ['audit_logs', 'case_messages', 'case_events', 'case_observations']) await assert.rejects(db.query(`update ${t} set ${{ audit_logs: 'detail', case_messages: 'body', case_events: 'status', case_observations: 'body' }[t]} = 'x'`), /no se puede modificar/, t);
  });
  test('la fecha de grabación la pone la base aunque se mande otra', async () => {
    await llamar(SERVIDOR, `insert into audit_logs (action, created_at, occurred_at) values ('prueba', '2001-01-01', '2001-01-01')`);
    const a = await uno(`select created_at, occurred_at from audit_logs where action = 'prueba'`);
    assert.ok(Date.now() - new Date(a.created_at).getTime() < 60000); assert.equal(new Date(a.occurred_at).getFullYear() < 2002, true);
  });
});

describe('Numeración, importancia y cambios cruzados', () => {
  test('los casos se numeran solos y sin repetir', async () => {
    const ultimo = (await uno('select max(number) n from cases')).n, base = await uno('select client_id, contact_id, equipment_id from cases where equipment_id is not null limit 1');
    await llamar(SERVIDOR, `insert into cases (type, client_id, contact_id, equipment_id) values ('visita', $1, $2, $3), ('visita', $1, $2, $3)`, [base.client_id, base.contact_id, base.equipment_id]);
    const nuevos = (await db.query<any>('select number from cases where number > $1 order by 1', [ultimo])).rows.map(x => Number(x.number.slice(-4))), n = Number(ultimo.slice(-4));
    assert.deepEqual(nuevos, [n + 1, n + 2]);
  });
  test('la importancia combina prioridad del cliente y urgencia, y sigue a la clasificación', async () => {
    const c = async (clase: string, u: string) => (await uno(`select app.puntaje($1, $2)::int p`, [clase, u])).p;
    assert.deepEqual([await c('prioridad', 'alta'), await c('prioridad', 'baja'), await c('normal', 'alta'), await c('normal', 'baja')], [4, 2, 2, 0]);
    const cl = await uno(`select id, version from clients where crm_class = 'normal'`);
    await aplicar('rocio', { actualizar: [{ tabla: 'clients', id: cl.id, version: cl.version, fila: { crm_class: 'prioridad' } }] });
    assert.ok((await db.query<any>(`select importance from cases where client_id = $1 and status <> 'cerrado'`, [cl.id])).rows.every(x => x.importance >= 2));
  });
  test('si otra persona cambió el dato en el medio, no se pisa', async () => {
    const c = await uno(`select number, version from cases where status = 'asignada' limit 1`), cambio = (p: number) => ({ actualizar: [{ tabla: 'cases', id: c.number, version: c.version, fila: { price: p } }] });
    await aplicar('matias', cambio(10));
    await rechaza(aplicar('rocio', cambio(20)), /40001/, 'versión vieja');
    assert.equal(Number((await uno('select price from cases where number = $1', [c.number])).price), 10);
  });
  test('dos personas no se quedan con el mismo número', async () => {
    const k = await uno(`select year, last from counters where kind = 'caso'`), tomar = { contadores: [{ kind: 'caso', year: k.year, antes: k.last, despues: k.last + 1 }] };
    await aplicar('matias', tomar);
    await rechaza(aplicar('rocio', tomar), /40001/, 'mismo número');
  });
  test('todo o nada: si una parte falla, no queda nada a medias', async () => {
    const antes = (await uno('select count(*)::int n from case_messages')).n, n = (await uno('select number from cases limit 1')).number;
    await assert.rejects(aplicar('matias', { insertar: [{ tabla: 'case_messages', fila: { case_number: n, channel: 'interno', body: 'a medias' } }, { tabla: 'case_messages', fila: { case_number: n, channel: 'inventado', body: 'x' } }] }));
    assert.equal((await uno('select count(*)::int n from case_messages')).n, antes);
  });
});

describe('Cuentas', () => {
  const cuenta = (datos: object, quien: string = id.alan, cual: string = crypto.randomUUID()) => funcion(SERVIDOR, 'guardar_cuenta', [quien, cual, JSON.stringify(datos)]);
  test('al desactivar a alguien deja de ver todo en el momento', async () => {
    const antes = await funcion(persona('javier'), 'portal_cliente');
    assert.ok(antes.cases.length);
    await cuenta({ active: false }, id.alan, id.javier);
    assert.equal(await funcion(persona('javier'), 'mi_sesion'), null);
    assert.equal(await funcion(persona('javier'), 'portal_cliente'), null);
    await cuenta({ active: true }, id.alan, id.javier);
    assert.ok(await funcion(persona('javier'), 'mi_sesion'));
  });
  test('nadie queda sin responsable ni el portal sin administrador', async () => {
    await rechaza(cuenta({ active: false }, id.alan, id.matias), /clientes o técnicos a cargo/, 'coordinador con cartera');
    await rechaza(cuenta({ active: false }, id.alan, id.cristian), /pendientes/, 'técnico con visitas');
    await rechaza(cuenta({ active: false }, id.alan, id.alan), /vos mismo/, 'uno mismo');
    await rechaza(cuenta({ role: 'cliente', full_name: 'X' }), /empresa/, 'cliente sin empresa');
    await rechaza(cuenta({ role: 'tecnico', full_name: 'X' }), /coordinador/, 'técnico sin coordinador');
  });
  test('un técnico pasa de Matías a Rocío y queda anotado', async () => {
    await cuenta({ coordinator_id: id.rocio }, id.alan, id.cristian);
    assert.match((await uno(`select detail from audit_logs where source = 'accion' order by id desc limit 1`)).detail, /Cristian · depende de: Matías → Rocío/);
    await cuenta({ coordinator_id: id.matias }, id.alan, id.cristian);
  });
});

describe('Seguimiento sin ingresar', () => {
  test('muestra el recorrido y nada que identifique al cliente', async () => {
    const c = await uno(`select number, waybill from cases where status = 'despachado'`);
    for (const codigo of [c.number, c.number.toLowerCase(), c.waybill]) {
      const r = await funcion(SERVIDOR, 'seguimiento_publico', [codigo]), todo = JSON.stringify(r);
      assert.equal(r.cases[0].number, c.number);
      assert.doesNotMatch(todo, /Gráfica|Paula|Javier|Batán|Ruta 88|PS4-25|"serial"|HanColor|description|resolution":/i);
    }
    for (const x of ['CASO-2026-9999', '0013', '', '%', `' or 1=1 --`]) assert.equal(await funcion(SERVIDOR, 'seguimiento_publico', [x]), null, x);
  });
});

/* Las mismas cuentas que hacía el prototipo (validadas con el cliente), en JavaScript: tienen que dar igual que en la base */
describe('Los informes dan lo mismo en la base que con las fórmulas validadas', () => {
  test('tres meses, todos los indicadores', async () => {
    const S = crearReglas(armarDb(await funcion(persona('matias'), 'portal_ricser'))) as any, casos = S.db.casos as any[], mesDe = (f: string) => String(f).slice(0, 7);
    const pct = (a: number, b: number) => (b ? Math.round(a / b * 100) : null), prom = (l: number[]) => (l.length ? l.reduce((s, x) => s + x, 0) / l.length : null);
    const cerrados = (m: string) => casos.filter(c => c.cerrado && mesDe(c.cerrado) === m), creados = (m: string) => casos.filter(c => mesDe(c.creado) === m);
    const horas = (l: any[]) => l.map(c => { const r = S.primeraRespuesta(c); return r ? U.minutosHabiles(c.creado, r) / 60 : null; }).filter(x => x != null) as number[];
    const servicio = (c: any) => ['visita', 'remoto', 'taller'].includes(c.tipo) && S.completado(c);
    const igual = (a: any, b: any, que: string) => (typeof a === 'number' && typeof b === 'number' ? assert.ok(Math.abs(a - b) < 0.002, `${que}: ${a} ≠ ${b}`) : assert.deepEqual(a, b, que));
    let revisados = 0;
    for (const mes of [0, 1, 2].map(i => U.sumarMeses(U.mesActual(), -i))) {
      const r = await funcion(persona('alan'), 'informe_gestion', [mes]);
      for (const t of S.tecnicos()) {
        const l = cerrados(mes).filter(c => servicio(c) && (c.tipo === 'taller' ? c.taller.reparaciones.some((x: any) => x.tecnicoId === t.id) : c.tecnicoId === t.id)), con = l.filter(c => typeof c.primeraVez === 'boolean');
        const js = { servicios: l.length, efectividad: pct(con.filter(c => c.primeraVez).length, con.length), dias: prom(l.map(c => U.diasEntre(c.creado, c.cerrado))), horas: casos.filter(c => c.taller).flatMap(c => c.taller.reparaciones).filter((x: any) => x.tecnicoId === t.id && mesDe(x.fecha) === mes).reduce((n: number, x: any) => n + x.horas, 0), abiertos: casos.filter(c => S.abierto(c) && c.tecnicoId === t.id).length };
        Object.entries(js).forEach(([k, v]) => { igual(r.tecnicos[t.id].a[k], v, `${t.nombre} ${mes} ${k}`); revisados++; });
      }
      for (const u of S.coordinadores()) {
        const ce = cerrados(mes).filter(c => c.coordinadorId === u.id), cr = creados(mes).filter(c => c.coordinadorId === u.id), h = horas(cr), ab = casos.filter(c => S.abierto(c) && c.coordinadorId === u.id);
        const js = { creados: cr.length, cerrados: ce.length, respuesta: prom(h), rapidas: pct(h.filter(x => x <= 2).length, h.length), efectividad: pct(ce.filter(S.dentroDePlazo).length, ce.length), abiertos: ab.length, sinRespuesta: ab.filter(c => !['telefono', 'taller'].includes(c.canal) && !S.primeraRespuesta(c)).length,
          garantias: ab.filter(c => c.fabrica).length, visitas: ce.filter(c => c.tipo === 'visita' && S.completado(c)).length, porTipo: Object.keys(S.TIPOS).map(k => [k, cr.filter(c => c.tipo === k).length, ce.filter(c => c.tipo === k).length]) };
        Object.entries(js).forEach(([k, v]) => { igual(r.coordinadores[u.id].a[k], v, `${u.nombre} ${mes} ${k}`); revisados++; });
      }
      const ce = cerrados(mes), se = ce.filter(c => servicio(c) && typeof c.primeraVez === 'boolean'), ga = casos.filter(c => c.fabrica && c.fabrica.respondido && mesDe(c.fabrica.respondido) === mes);
      const js = { efectividad: pct(ce.filter(S.dentroDePlazo).length, ce.length), primeraVez: pct(se.filter(c => c.primeraVez).length, se.length), respuesta: prom(horas(creados(mes))), resolucion: prom(ce.map(c => U.diasEntre(c.creado, c.cerrado))), rechazo: pct(ga.filter(c => c.fabrica.resolucion === 'rechazada').length, ga.length), cerrados: ce.length };
      Object.entries(js).forEach(([k, v]) => { igual(r.global.a[k], v, `general ${mes} ${k}`); revisados++; });
    }
    assert.ok(revisados > 90);
  });
  test('detecta la falla que se repite', async () => {
    const mes = U.sumarMeses(U.mesActual(), -1), r = await funcion(persona('alan'), 'informe_gestion', [mes]);
    const d = r.fallas.find((f: Fila) => f.pieza === 'Damper' && f.modelo === 'DTF UV 60 cm');
    assert.ok(d && d.n === 3 && d.etiquetas.includes('Recurrente'));
  });
});

describe('La carga inicial del portal real', () => {
  test('crea solo al equipo de Ricser y a HanColor: ningún cliente, caso, equipo ni repuesto de ejemplo', async () => {
    const otra = await mkdtemp(join(tmpdir(), 'ricser-real-')), db2 = await crearBase(), sb2 = await servirSupabase(db2, { carpeta: otra });
    try {
      const r = await sembrar(createClient(sb2.url, CLAVES.servidor, { auth: { persistSession: false } }), { clave: 'otra-clave-cualquiera' });
      assert.deepEqual([r.nuevo, r.casos, r.credenciales.length], [true, 0, EQUIPO.length]);
      const nombre = (clave?: string) => EQUIPO.find(c => c.clave === clave)?.nombre ?? null, orden = (a: any[], b: any[]) => a[0].localeCompare(b[0]);
      const perfiles = (await db2.query<any>(`select p.full_name, p.role, c.full_name as jefe, p.active from public.profiles p left join public.profiles c on c.id = p.coordinator_id`)).rows;
      assert.deepEqual(perfiles.map(p => [p.full_name, p.role, p.jefe, p.active]).sort(orden), EQUIPO.map(c => [c.nombre, c.rol, nombre(c.coordinador), true]).sort(orden));
      assert.equal((await db2.query<any>(`select count(*)::int n from auth.users`)).rows[0].n, EQUIPO.length, 'una cuenta para ingresar por persona');
      for (const t of TABLAS.filter(x => !['profiles', 'audit_logs', 'rate_limits'].includes(x))) assert.equal((await db2.query<any>(`select count(*)::int n from public.${t}`)).rows[0].n, 0, t);
      assert.equal((await sembrar(createClient(sb2.url, CLAVES.servidor, { auth: { persistSession: false } }))).nuevo, false, 'y si se corre otra vez no duplica nada');
    } finally { await sb2.cerrar(); await db2.close(); await rm(otra, { recursive: true, force: true }); }
  });
});
