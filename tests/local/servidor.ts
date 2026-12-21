/* Imita la API de Supabase (ingreso, funciones de la base y archivos) sobre el Postgres local de base.ts, lo justo que usa
   el portal. Sirve para las pruebas y para ver el portal en esta computadora sin cuenta de Supabase. No se publica. */
import type { PGlite } from '@electric-sql/pglite';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, randomUUID, scryptSync, sign, timingSafeEqual, verify } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { como, type Identidad } from './base.ts';

export const CLAVES = { publica: 'sb_publishable_local', servidor: 'sb_secret_local' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;
const b64 = (x: Buffer | string) => Buffer.from(x).toString('base64url');
const hash = (clave: string) => { const sal = randomBytes(16); return `${sal.toString('hex')}:${scryptSync(clave, sal, 32).toString('hex')}`; };
const coincide = (clave: string, guardada: string) => { const [s, h] = guardada.split(':'); return !!h && timingSafeEqual(scryptSync(clave, Buffer.from(s, 'hex'), 32), Buffer.from(h, 'hex')); };

export type Supabase = { url: string; correos: { para: string; enlace: string }[]; cerrar: () => Promise<void>; pedidos: string[] };

/* Con qué se firman las sesiones. El portal local la guarda: si no, cada vez que se reinicia habría que volver a ingresar */
function llaves(archivo?: string) {
  if (archivo && existsSync(archivo)) { const privateKey = createPrivateKey(readFileSync(archivo, 'utf8')); return { privateKey, publicKey: createPublicKey(privateKey) }; }
  const nuevas = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  if (archivo) writeFileSync(archivo, nuevas.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  return nuevas;
}

export async function servirSupabase(db: PGlite, o: { puerto?: number; carpeta: string; vence?: number; llave?: string }): Promise<Supabase> {
  const { privateKey, publicKey } = llaves(o.llave);
  const kid = createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex').slice(0, 24), jwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'ES256', use: 'sig', key_ops: ['verify'] };
  const correos: Supabase['correos'] = [], pedidos: string[] = [], codigos = new Map<string, { id: string; reto: string }>(), subidas = new Map<string, string>(), renovados = new Map<string, { sesion: Json; cuando: number }>();
  const VENCE = o.vence ?? 3600;

  const firmar = (c: Json) => { const t = `${b64(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid }))}.${b64(JSON.stringify(c))}`; return `${t}.${sign('sha256', Buffer.from(t), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`; };
  const leerToken = (t: string): Json | null => {
    const [c, p, f] = t.split('.');
    if (!f || !verify('sha256', Buffer.from(`${c}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(f, 'base64url'))) return null;
    const datos = JSON.parse(Buffer.from(p, 'base64url').toString());
    return datos.exp > Date.now() / 1000 ? datos : null;
  };
  const fila = async (sql: string, args: any[] = []) => (await db.query<Json>(sql, args)).rows[0];
  const usuario = (u: Json) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.email_confirmed_at, app_metadata: u.raw_app_meta_data, user_metadata: u.raw_user_meta_data, identities: [], created_at: u.created_at, updated_at: u.updated_at });
  const sesionPara = async (u: Json) => {
    const refresh = randomBytes(12).toString('hex'), s = await fila('insert into auth.sessions (user_id, refresh_token) values ($1, $2) returning id', [u.id, refresh]), ahora = Math.floor(Date.now() / 1000);
    const access = firmar({ iss: 'local', sub: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, session_id: s!.id, iat: ahora, exp: ahora + VENCE });
    return { access_token: access, token_type: 'bearer', expires_in: VENCE, expires_at: ahora + VENCE, refresh_token: refresh, user: usuario(u) };
  };
  const vetado = (u: Json) => u.banned_until && new Date(u.banned_until) > new Date();
  const enlace = async (correo: string) => { const token = createHash('sha256').update(randomBytes(32)).digest('hex'); await db.query('update auth.users set recovery_token = $1, recovery_sent_at = now() where email = $2', [token, correo]); return token; };

  async function cuerpo(req: IncomingMessage) { const p: Buffer[] = []; for await (const x of req) p.push(x as Buffer); return Buffer.concat(p); }
  const falla = (estado: number, code: string, message: string) => Object.assign(new Error(message), { estado, code });

  async function auth(metodo: string, ruta: string, q: URLSearchParams, b: Json, quien: Identidad, token: string): Promise<[number, any]> {
    if (ruta === '/.well-known/jwks.json') return [200, { keys: [jwk] }];
    if (ruta === '/token') {
      const tipo = q.get('grant_type');
      if (tipo === 'password') {
        const u = await fila('select * from auth.users where email = $1', [String(b.email).toLowerCase()]);
        if (!u || !coincide(String(b.password), u.encrypted_password)) throw falla(400, 'invalid_credentials', 'Invalid login credentials');
        if (vetado(u)) throw falla(400, 'user_banned', 'User is banned');
        return [200, await sesionPara(u)];
      }
      if (tipo === 'refresh_token') {
        /* Como Supabase: dos pedidos a la vez con el mismo token reciben la misma sesión nueva */
        const ya = renovados.get(b.refresh_token);
        if (ya && Date.now() - ya.cuando < 10000) return [200, ya.sesion];
        const s = await fila('select s.id as sesion, u.* from auth.sessions s join auth.users u on u.id = s.user_id where s.refresh_token = $1 and not s.revoked', [b.refresh_token]);
        if (!s || vetado(s)) throw falla(400, 'refresh_token_not_found', 'Invalid Refresh Token');
        await db.query('update auth.sessions set revoked = true where id = $1', [s.sesion]);
        const nueva = await sesionPara(s);
        renovados.set(b.refresh_token, { sesion: nueva, cuando: Date.now() });
        return [200, nueva];
      }
      const c = codigos.get(b.auth_code);
      if (!c || createHash('sha256').update(String(b.code_verifier)).digest('base64url') !== c.reto) throw falla(400, 'bad_code_verifier', 'code challenge does not match');
      codigos.delete(b.auth_code);
      return [200, await sesionPara((await fila('select * from auth.users where id = $1', [c.id]))!)];
    }
    if (ruta === '/recover') {
      const u = await fila('select * from auth.users where email = $1', [String(b.email).toLowerCase()]);
      if (u) { const codigo = randomUUID(); codigos.set(codigo, { id: u.id, reto: b.code_challenge }); correos.push({ para: u.email, enlace: `${q.get('redirect_to')}?code=${codigo}` }); }
      return [200, {}];
    }
    if (ruta === '/verify') {
      const u = b.token_hash ? await fila('select * from auth.users where recovery_token = $1', [b.token_hash]) : null;
      if (!u || vetado(u)) throw falla(403, 'otp_expired', 'Email link is invalid or has expired');
      await db.query(`update auth.users set recovery_token = '' where id = $1`, [u.id]);
      return [200, await sesionPara(u)];
    }
    if (ruta === '/user') {
      if (!quien.id) throw falla(401, 'no_authorization', 'This endpoint requires a Bearer token');
      if (metodo === 'PUT') {
        const u = await fila('select * from auth.users where id = $1', [quien.id]);
        if (b.password && coincide(b.password, u!.encrypted_password)) throw falla(422, 'same_password', 'New password should be different from the old password.');
        if (b.password) await db.query('update auth.users set encrypted_password = $1, updated_at = now() where id = $2', [hash(b.password), quien.id]);
      }
      return [200, usuario((await fila('select * from auth.users where id = $1', [quien.id]))!)];
    }
    if (ruta === '/logout') {
      const s = leerToken(token)?.session_id, alcance = q.get('scope');
      if (quien.id) await db.query(`update auth.sessions set revoked = true where user_id = $1 and case $2 when 'others' then id <> $3 when 'local' then id = $3 else true end`, [quien.id, alcance ?? 'global', s ?? randomUUID()]);
      return [204, null];
    }
    if (ruta.startsWith('/admin')) {
      if (quien.rol !== 'service_role') throw falla(403, 'not_admin', 'User not allowed');
      const id = ruta.split('/')[3];
      if (ruta === '/admin/generate_link') {
        const u = await fila('select * from auth.users where email = $1', [String(b.email).toLowerCase()]);
        if (!u) throw falla(404, 'user_not_found', 'User not found');
        const t = await enlace(u.email);
        return [200, { ...usuario(u), action_link: `http://local/verify?token=${t}`, email_otp: '000000', hashed_token: t, redirect_to: '', verification_type: 'recovery' }];
      }
      if (metodo === 'POST') {
        const correo = String(b.email).toLowerCase();
        if (await fila('select 1 from auth.users where email = $1', [correo])) throw falla(422, 'email_exists', 'A user with this email address has already been registered');
        return [200, usuario((await fila('insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data) values (coalesce($1::uuid, gen_random_uuid()), $2, $3, now(), $4) returning *', [b.id ?? null, correo, hash(b.password ?? randomUUID()), JSON.stringify(b.app_metadata ?? {})]))!)];
      }
      if (metodo === 'GET' && !id) return [200, { users: (await db.query<Json>('select * from auth.users order by created_at')).rows.map(usuario), aud: 'authenticated' }];
      if (metodo === 'DELETE') { await db.query('delete from auth.sessions where user_id = $1', [id]); await db.query('delete from auth.users where id = $1', [id]); return [200, {}]; }
      if (b.email) { if (await fila('select 1 from auth.users where email = $1 and id <> $2', [String(b.email).toLowerCase(), id])) throw falla(422, 'email_exists', 'already been registered'); await db.query('update auth.users set email = $1 where id = $2', [String(b.email).toLowerCase(), id]); }
      if (b.password) await db.query('update auth.users set encrypted_password = $1 where id = $2', [hash(b.password), id]);
      if (b.ban_duration) await db.query(`update auth.users set banned_until = case when $1 = 'none' then null else now() + interval '100 years' end where id = $2`, [b.ban_duration, id]);
      const u = await fila('select * from auth.users where id = $1', [id]);
      if (!u) throw falla(404, 'user_not_found', 'User not found');
      return [200, usuario(u)];
    }
    throw falla(404, 'not_found', ruta);
  }

  const nombre = (x: string) => { if (!/^[a-z_][a-z0-9_]*$/.test(x)) throw falla(400, 'PGRST100', 'nombre inválido'); return `"${x}"`; };
  async function rest(metodo: string, ruta: string, q: URLSearchParams, b: any, quien: Identidad, acepta: string): Promise<[number, any]> {
    if (ruta.startsWith('/rpc/')) {
      const fn = ruta.slice(5), p = await fila(`select p.proargnames as nombres, array(select format_type(t, null) from unnest(p.proargtypes) with ordinality as x (t, i) order by i) as tipos from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [fn]);
      if (!p) throw falla(404, 'PGRST202', `Could not find the function public.${fn} in the schema cache`);
      const nombres: string[] = (p.nombres ?? []).filter((n: string) => n in (b ?? {}));
      const tipo = (n: string) => p.tipos[(p.nombres as string[]).indexOf(n)];
      const sql = nombres.length ? `select public.${nombre(fn)}(${nombres.map(n => `${nombre(n)} => x.${nombre(n)}`).join(', ')}) as r from jsonb_to_record($1::jsonb) as x (${nombres.map(n => `${nombre(n)} ${tipo(n)}`).join(', ')})` : `select public.${nombre(fn)}() as r`;
      const { rows } = await como(db, quien, tx => tx.query<Json>(sql, nombres.length ? [JSON.stringify(b)] : []));
      return [200, rows[0]?.r ?? null];
    }
    const tabla = nombre(ruta.slice(1));
    if (metodo === 'GET') {
      const filtros = [...q.entries()].filter(([k]) => !['select', 'limit', 'order', 'offset'].includes(k)), args: string[] = [];
      const donde = filtros.map(([k, v]) => { if (!v.startsWith('eq.')) throw falla(400, 'PGRST100', 'filtro no soportado en el emulador'); args.push(v.slice(3)); return `${nombre(k)}::text = $${args.length}`; });
      const columnas = (q.get('select') ?? '*').split(',').map(c => (c.trim() === '*' ? '*' : nombre(c.trim()))).join(', ');
      const { rows } = await como(db, quien, tx => tx.query<Json>(`select ${columnas} from public.${tabla}${donde.length ? ` where ${donde.join(' and ')}` : ''}${q.get('limit') ? ` limit ${Number(q.get('limit'))}` : ''}`, args));
      if (!acepta.includes('pgrst.object')) return [200, rows];
      if (rows.length === 1) return [200, rows[0]];
      throw falla(406, 'PGRST116', `The result contains ${rows.length} rows`);
    }
    const filas: Json[] = Array.isArray(b) ? b : [b], clave = (q.get('id') ?? q.get('number') ?? '').replace(/^eq\./, '');
    if (metodo === 'POST') {
      const cols = [...new Set(filas.flatMap(Object.keys))];
      if (filas.length) await como(db, quien, tx => tx.query(`insert into public.${tabla} (${cols.map(nombre).join(', ')}) select ${cols.map(nombre).join(', ')} from jsonb_populate_recordset(null::public.${tabla}, $1)`, [JSON.stringify(filas)]));
      return [201, null];
    }
    /* Escribir directo en una tabla: se deja pasar al motor para comprobar que los permisos lo impiden */
    const columna = q.has('number') ? 'number' : 'id';
    const { affectedRows } = await como(db, quien, tx => (metodo === 'DELETE' ? tx.query(`delete from public.${tabla} where ${columna}::text = $1`, [clave]) : tx.query(`update public.${tabla} set ${Object.keys(filas[0]).map((k, i) => `${nombre(k)} = $${i + 2}`).join(', ')} where ${columna}::text = $1`, [clave, ...Object.values(filas[0])])));
    return [200, { filas: affectedRows }];
  }

  async function archivos(req: IncomingMessage, res: ServerResponse, ruta: string, q: URLSearchParams, quien: Identidad): Promise<[number, any] | null> {
    const partes = ruta.match(/^\/object\/(upload\/sign|sign)\/([^/]+)\/(.+)$/), directa = !partes && req.method === 'POST' ? ruta.match(/^\/object\/([^/]+)\/(.+)$/) : null;
    if (directa) { // subida con la clave del servidor (la usa el seed)
      if (quien.rol !== 'service_role') throw falla(403, 'Unauthorized', 'new row violates row-level security policy');
      const [, bucket, camino] = directa, disco = join(o.carpeta, bucket, decodeURIComponent(camino)), datos = await cuerpo(req);
      await mkdir(dirname(disco), { recursive: true });
      await writeFile(disco, datos);
      await db.query('insert into storage.objects (bucket_id, name, metadata) values ($1, $2, $3) on conflict (bucket_id, name) do update set metadata = excluded.metadata', [bucket, decodeURIComponent(camino), JSON.stringify({ size: datos.length, mimetype: String(req.headers['content-type']) })]);
      return [200, { Key: `${bucket}/${camino}`, Id: randomUUID() }];
    }
    if (!partes) throw falla(404, 'not_found', ruta);
    const [, que, bucket, camino] = partes, archivo = decodeURIComponent(camino), disco = join(o.carpeta, bucket, archivo);
    if (req.method === 'POST') {
      if (quien.rol !== 'service_role') throw falla(403, 'Unauthorized', 'new row violates row-level security policy');
      if (que === 'sign' && !(await fila('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, archivo]))) throw falla(404, 'not_found', 'Object not found');
      const t = randomUUID();
      subidas.set(t, `${que}:${archivo}`);
      return [200, que === 'sign' ? { signedURL: `/object/sign/${bucket}/${camino}?token=${t}` } : { url: `/object/upload/sign/${bucket}/${camino}?token=${t}` }];
    }
    if (subidas.get(q.get('token') ?? '') !== `${que}:${archivo}`) throw falla(400, 'InvalidJWT', 'jwt expired');
    const b = await fila('select * from storage.buckets where id = $1', [bucket]);
    if (req.method === 'PUT') {
      const datos = await cuerpo(req), mime = String(req.headers['content-type'] ?? '').split(';')[0];
      if (datos.length > Number(b!.file_size_limit)) throw falla(413, 'Payload too large', 'The object exceeded the maximum allowed size');
      if (!b!.allowed_mime_types.includes(mime)) throw falla(415, 'invalid_mime_type', `mime type ${mime} is not supported`);
      if (await fila('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, archivo])) throw falla(409, 'Duplicate', 'The resource already exists');
      await mkdir(dirname(disco), { recursive: true });
      await writeFile(disco, datos);
      await db.query('insert into storage.objects (bucket_id, name, metadata) values ($1, $2, $3)', [bucket, archivo, JSON.stringify({ size: datos.length, mimetype: mime })]);
      return [200, { Key: `${bucket}/${archivo}` }];
    }
    const { metadata } = (await fila('select metadata from storage.objects where bucket_id = $1 and name = $2', [bucket, archivo]))!;
    res.writeHead(200, { 'content-type': metadata.mimetype, 'access-control-allow-origin': '*' });
    res.end(await readFile(disco));
    return null;
  }

  const servidor = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x'), [, api, , ...resto] = url.pathname.split('/'), ruta = '/' + resto.join('/');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    const contestar = (estado: number, b: any) => { res.writeHead(estado, { 'content-type': 'application/json', ...cors }); res.end(estado === 204 || b === undefined ? '' : JSON.stringify(b)); };
    try {
      const token = String(req.headers.authorization ?? '').replace(/^Bearer /i, ''), apikey = String(req.headers.apikey ?? '');
      const c = token === CLAVES.servidor || (!token && apikey === CLAVES.servidor) ? null : token && token !== CLAVES.publica ? leerToken(token) : undefined;
      if (c === null && token !== CLAVES.servidor && apikey !== CLAVES.servidor) throw falla(401, 'PGRST301', 'JWT expired or invalid');
      const quien: Identidad = c === null ? { rol: 'service_role' } : c ? { rol: 'authenticated', id: c.sub } : { rol: 'anon' };
      pedidos.push(`${req.method} ${url.pathname} ${quien.rol}`);
      if (api === 'storage') { const r = await archivos(req, res, ruta, url.searchParams, quien); if (r) contestar(...r); return; }
      if (apikey !== CLAVES.publica && apikey !== CLAVES.servidor && !ruta.startsWith('/.well-known')) throw falla(401, 'no_api_key', 'No API key found in request');
      const datos = await cuerpo(req), b = datos.length ? JSON.parse(datos.toString()) : {};
      if (api === 'auth') contestar(...await auth(req.method!, ruta, url.searchParams, b, quien, token));
      else if (api === 'rest') contestar(...await rest(req.method!, ruta, url.searchParams, b, quien, String(req.headers.accept ?? '')));
      else contestar(404, { message: 'no existe' });
    } catch (e) {
      const x = e as { estado?: number; code?: string; message: string; detail?: string; where?: string };
      if (!x.estado && !x.code) console.error('[supabase local]', req.method, url.pathname, e);
      /* Como PostgREST: los errores de la base viajan con su código */
      contestar(x.estado ?? (x.code === '42501' ? 403 : x.code === '23505' ? 409 : 400), { code: x.code ?? 'XX000', error_code: x.code, message: x.message, msg: x.message, details: x.detail ?? null, hint: null });
    }
  });
  await new Promise<void>(ok => servidor.listen(o.puerto ?? 0, '127.0.0.1', ok));
  const puerto = (servidor.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${puerto}`, correos, pedidos, cerrar: () => new Promise(ok => { servidor.closeAllConnections(); servidor.close(() => ok()); }) };
}
