/* Pruebas rápidas, sin navegador: fechas, traducción entre la base y el portal, permisos y mail a HanColor. */
import './local/ganchos.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';
import { U } from '../portal/util.js';
import { crearReglas, dbVacia } from '../portal/reglas.js';
import { ACCIONES, casoPropio, type Sesion } from '../servidor/permisos.ts';
import { compararConFoto, leerCaso, sacarFoto } from '../servidor/traductor.ts';

describe('Hora argentina, esté donde esté la máquina', () => {
  const cuenta = `import { U } from ${JSON.stringify(new URL('../portal/util.js', import.meta.url).href)}; const l = '2026-12-17T23:30:00'; console.log([U.fecha(l), U.hora(l), U.dia(l), U.aFecha(l).toISOString(), U.iso(new Date('2026-12-18T02:30:00Z')), U.fecha('2026-12-17'), U.enHorario(U.aFecha('2026-12-17T17:59:00')), U.enHorario(U.aFecha('2026-12-17T18:00:00')), U.iso(U.proximaApertura('2026-12-18T19:00:00')), U.minutosHabiles('2026-12-18T17:00:00', '2026-12-21T10:00:00'), U.sumarMeses('2026-01', -1)].join('|'));`;
  const bien = '17/12/2026|23:30|jue 17 dic|2026-12-18T02:30:00.000Z|2026-12-17T23:30:00|17/12/2026|true|false|2026-12-21T09:00:00|120|2025-12';
  for (const zona of ['UTC', 'America/Argentina/Buenos_Aires', 'Asia/Shanghai', 'America/New_York']) test(zona, () => {
    assert.equal(execFileSync(process.execPath, ['--input-type=module', '-e', `process.env.TZ = ${JSON.stringify(zona)}; ${cuenta.replace('import { U } from', 'const { U } = await import(').replace('; const l', '); const l')}`], { encoding: 'utf8' }).trim(), bien);
  });
  test('el turno que se carga en Argentina se guarda con su hora real', () => assert.equal(U.aFecha('2026-12-21T10:00').toISOString(), '2026-12-21T13:00:00.000Z'));
});

describe('Traducción entre la base y el portal', () => {
  const fila = { number: 'CASO-2026-0001', type: 'taller', status: 'presupuesto', urgency: 'media', channel: 'taller', off_hours: false, client_id: 'c', contact_id: 'p', equipment_id: 'e', billing_entity_id: null, coordinator_id: 'u', technician_id: 't', origin_case: null, subtype: '', equipment_state: '', piece: '', description: 'x', items: [], contact_schedule: null, coverage: 'cargo', scheduled_at: null, shipping_origin: '', cost: '10.50', price: 353, created_at: '2026-12-17T12:00:00+00:00', last_activity_at: '2026-12-17T12:00:00+00:00', closed_at: null, client_notice: null, first_time_fix: null, resolution: '',
    workshop: { ingreso: '2026-12-17T09:00:00', accesorios: [], repuestos: [], reparaciones: [], vigente: 2, presupuestos: [{ version: 1, respuesta: 'reemplazado', lineas: [] }, { version: 2, respuesta: 'pendiente', lineas: [] }] }, workshop_draft: null };
  test('el presupuesto vigente es el de la lista, no una copia', () => { const c = leerCaso(fila); assert.equal(c.taller.presupuesto, c.taller.presupuestos[1]); assert.equal(c.costos.costo, 10.5); assert.equal(c.creado, '2026-12-17T09:00:00'); });
  test('leer y no cambiar nada no guarda nada', () => { const db = { ...dbVacia(), casos: [leerCaso(fila)] }, r = compararConFoto(db, sacarFoto(db), new Map()); assert.deepEqual([r.insertar, r.actualizar, r.contadores], [[], [], []]); });
  test('un cambio manda solo lo que cambió, con su versión', () => {
    const db = { ...dbVacia(), casos: [leerCaso(fila)] }, foto = sacarFoto(db);
    db.casos[0].prioridad = 'alta'; db.casos[0].hitos.push({ estado: 'repuesto', quien: 'Matías', rol: 'Coordinación', fecha: '2026-12-17T10:00:00' });
    const r = compararConFoto(db, foto, new Map([['cases:CASO-2026-0001', 7]]));
    assert.deepEqual(r.actualizar, [{ tabla: 'cases', id: 'CASO-2026-0001', version: 7, fila: { urgency: 'alta' } }]);
    assert.deepEqual(r.insertar.map(x => [x.tabla, x.fila.status]), [['case_events', 'repuesto']]);
  });
});

describe('Permisos por rol en el servidor', () => {
  const S = crearReglas(dbVacia()) as unknown as Record<string, unknown>;
  test('cada acción existe en las reglas y tiene dueño', () => { for (const [n, a] of Object.entries(ACCIONES)) { assert.equal(typeof S[n], 'function', n); assert.ok(a.roles.length, n); assert.ok(!a.roles.includes('admin_general') || n === 'crearCliente', `${n}: el Administrador mira, no toca`); } });
  test('qué puede hacer cada uno fuera de Coordinación', () => {
    const de = (r: string) => Object.entries(ACCIONES).filter(([, a]) => (a.roles as string[]).includes(r)).map(([n]) => n).sort();
    assert.deepEqual(de('cliente'), ['adjuntar', 'crearCaso', 'mensaje', 'registrarConsulta']);
    assert.deepEqual(de('tecnico'), ['abrirConsultaTec', 'cargarFotos', 'cargarInforme', 'cerrarCasoTecnico', 'llegarASitio', 'notaTaller', 'reportarGarantia', 'resolverConsultaTec', 'responderConsultaTec']);
    assert.deepEqual(de('fabrica'), ['despachar', 'despacharPedido', 'leerAvisos', 'mensaje', 'responderFabrica']);
  });
  test('el navegador pide las mismas acciones que autoriza el servidor', async () => {
    const lista = (await readFile(fileURLToPath(new URL('../portal/almacen.js', import.meta.url)), 'utf8')).match(/const ACCIONES = \[([\s\S]*?)\];/)![1].match(/'(\w+)'/g)!.map(x => x.slice(1, -1));
    assert.deepEqual([...lista, 'guardarBorrador', 'presupuestar'].filter(x => x !== 'reintentarMail').sort(), Object.keys(ACCIONES).sort());
  });
  test('un caso ajeno no existe', () => {
    const s = (rol: string, x = {}) => ({ id: 'yo', rol, empresa: 'c1', ...x }) as unknown as Sesion, c = { clienteId: 'c1', tecnicoId: 'yo', tipo: 'visita', fabrica: null };
    assert.deepEqual([casoPropio(c, s('cliente')), casoPropio({ ...c, clienteId: 'c2' }, s('cliente')), casoPropio({ ...c, tipo: 'insumos' }, s('cliente')), casoPropio(c, s('tecnico')), casoPropio({ ...c, tecnicoId: 'otro' }, s('tecnico')), casoPropio(c, s('fabrica')), casoPropio(undefined, s('coordinacion'))], [true, false, false, true, false, false, false]);
  });
});

describe('Turnos de visitas y conexiones', () => {
  const armar = (tipo: 'visita' | 'remoto') => {
    const reloj = { hora: '2026-12-29T15:00:00' }, actor = { id: 'm', nombre: 'Matías', rol: 'Coordinación' };
    const db = { ...dbVacia(), usuarios: [{ id: 'm', nombre: 'Matías', rol: 'Coordinación' }, { id: 't1', nombre: 'Ian', rol: 'Técnico' }, { id: 't2', nombre: 'Hugo', rol: 'Técnico' }], clientes: [{ id: 'c', nombre: 'Cliente', coordinadorId: 'm' }], contactos: [{ id: 'p', clienteId: 'c', nombre: 'Ana', telefono: '2364555010' }],
      equipos: [{ id: 'e', clienteId: 'c', modelo: 'M', serie: '1', operacion: 'operativo', direccion: 'D', localidad: 'L', codigos: [] }] };
    const S = crearReglas(db as never, { ahora: () => reloj.hora }) as unknown as Record<string, (...a: unknown[]) => { error?: string; caso: { id: string; estado: string; turno: string; tecnicoId: string } }>;
    const { caso } = S.crearCaso({ tipo, canal: 'telefono', clienteId: 'c', contactoId: 'p', equipoId: 'e', estadoEquipo: 'preventivo', subtipo: (S as unknown as { SUBTIPOS: string[] }).SUBTIPOS[1] }, actor);
    return { reloj, caso, poner: (turno: string, tec = 't1') => (tipo === 'visita' ? S.asignarVisita(caso.id, tec, turno, actor) : S.agendarRemoto(caso.id, turno, tec, actor)).error };
  };
  for (const tipo of ['visita', 'remoto'] as const) test(tipo, () => {
    const { reloj, caso, poner } = armar(tipo);
    assert.match(poner('2026-12-28T10:00')!, /anterior a hoy/); assert.equal(caso.estado, 'nuevo'); assert.equal(caso.turno, '');
    assert.equal(poner('2026-12-29T09:00'), undefined, 'hoy más temprano se puede: a veces se anota con el técnico en camino'); assert.equal(caso.turno, '2026-12-29T09:00:00');
    reloj.hora = '2026-12-31T09:00:00';
    assert.equal(poner('2026-12-29T09:00', 't2'), undefined, 'en una visita atrasada se puede cambiar solo el técnico'); assert.equal(caso.tecnicoId, 't2');
    assert.match(poner('2026-12-30T09:00')!, /anterior a hoy/); assert.equal(caso.turno, '2026-12-29T09:00:00');
    assert.equal(poner('2027-01-02T09:00'), undefined);
  });
});

describe('Mail a HanColor', () => {
  const w = { id: 'mail-1', recipient: 'uno@hancolor.example, dos@hancolor.example', subject: 'Nuevo caso · CASO-2026-0007', body: 'Ricser derivó un reclamo.\n\n<b>hola</b>', case_number: 'CASO-2026-0007' };
  const con = async (clave: string, responder: (u: string, o: RequestInit) => Response | Promise<Response>) => {
    const { enviarMail } = await import('../servidor/correo.ts'), antes = globalThis.fetch, info = console.info, err = console.error, pedidos: [string, RequestInit][] = [];
    globalThis.fetch = (async (u: string, o: RequestInit) => { pedidos.push([u, o]); return responder(u, o); }) as typeof fetch; console.info = console.error = () => {};
    process.env.RESEND_API_KEY = clave; process.env.EMAIL_FROM = 'Ricser <servicio@ricser.example>'; process.env.NEXT_PUBLIC_SITE_URL = 'https://portal.ricser.example';
    try { return { r: await enviarMail(w), pedidos }; } finally { globalThis.fetch = antes; console.info = info; console.error = err; }
  };
  test('con la clave cargada, sale por Resend con el enlace al caso', async () => {
    const { r, pedidos: [[url, o]] } = await con('re_prueba', () => Response.json({ id: 'x' })), c = JSON.parse(String(o.body)), h = o.headers as Record<string, string>;
    assert.deepEqual(r, { estado: 'enviado', error: '' });
    assert.equal(url, 'https://api.resend.com/emails'); assert.equal(h.Authorization, 'Bearer re_prueba'); assert.equal(h['Idempotency-Key'], 'mail-1');
    assert.deepEqual(c.to, ['uno@hancolor.example', 'dos@hancolor.example']); assert.equal(c.from, 'Ricser <servicio@ricser.example>');
    assert.match(c.html, /https:\/\/portal\.ricser\.example\/fabrica\/caso\/CASO-2026-0007/); assert.match(c.html, /&lt;b&gt;hola/); assert.match(c.text, /fabrica\/caso/);
  });
  test('sin clave no falla: queda como simulado', async () => { const { r, pedidos } = await con('', () => Response.error()); assert.equal(r.estado, 'simulado'); assert.equal(pedidos.length, 0); });
  test('si Resend lo rechaza o no hay conexión, dice por qué', async () => {
    assert.match((await con('re_x', () => Response.json({ message: 'The domain is not verified' }, { status: 403 }))).r.error, /403: The domain is not verified/);
    assert.match((await con('re_x', () => { throw new Error('red'); })).r.error, /No se pudo conectar/);
  });
});
