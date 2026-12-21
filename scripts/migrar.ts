/* Crea o actualiza las tablas en Supabase:  npm run db:migrar
   Usa POSTGRES_URL_NON_POOLING (la trae "vercel env pull .env.local" cuando Supabase está conectado al proyecto).
   Corre cada archivo de supabase/migrations una sola vez y en orden. Si uno falla, ese archivo no deja nada a medias.
   Lleva la cuenta en la misma tabla que la herramienta oficial, así que después se puede seguir con "supabase db push". */
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const RAIZ = fileURLToPath(new URL('..', import.meta.url)), CARPETA = `${RAIZ}supabase/migrations/`;
for (const f of ['.env.local', '.env']) if (existsSync(RAIZ + f)) process.loadEnvFile(RAIZ + f);
const direccion = process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_URL;
if (!direccion) { console.error('Falta POSTGRES_URL_NON_POOLING en .env.local. Traela con: vercel env pull .env.local'); process.exit(1); }

const url = new URL(direccion), local = ['localhost', '127.0.0.1'].includes(url.hostname);
url.searchParams.delete('sslmode'); url.searchParams.delete('supa');
/* Siempre cifrada. Supabase firma su certificado con una autoridad propia, que Node no trae */
const base = new pg.Client({ connectionString: url.href, ssl: local ? false : { rejectUnauthorized: false }, connectionTimeoutMillis: 15000 });
try {
  await base.connect();
  const { rows: [es] } = await base.query(`select to_regclass('auth.users') is not null and to_regclass('storage.buckets') is not null as supabase`);
  if (!es.supabase) throw new Error(`${url.hostname} no es una base de Supabase (¿será la del sitio anterior?). No se tocó nada.`);
  await base.query('create schema if not exists supabase_migrations');
  await base.query('create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text)');
  const hechas = new Set((await base.query('select version from supabase_migrations.schema_migrations')).rows.map(r => r.version));
  let nuevas = 0;
  for (const archivo of (await readdir(CARPETA)).filter(f => f.endsWith('.sql')).sort()) {
    const [, version, nombre] = archivo.match(/^(\d+)_(.+)\.sql$/)!;
    if (hechas.has(version)) continue;
    const sql = await readFile(CARPETA + archivo, 'utf8');
    process.stdout.write(`  ${archivo} … `);
    await base.query('begin');
    try {
      await base.query(sql);
      await base.query('insert into supabase_migrations.schema_migrations (version, statements, name) values ($1, $2, $3)', [version, [sql], nombre]);
      await base.query('commit');
    } catch (e) { await base.query('rollback'); console.log('falló'); throw e; }
    console.log('listo');
    nuevas++;
  }
  /* La API de Supabase guarda en memoria qué funciones hay: se le avisa que cambiaron */
  await base.query(`notify pgrst, 'reload schema'`);
  console.log(nuevas ? `Base al día: ${nuevas} ${nuevas === 1 ? 'cambio aplicado' : 'cambios aplicados'}.` : 'La base ya estaba al día.');
} catch (e) { console.error(`No se pudo completar: ${(e as Error).message}`); process.exitCode = 1; } finally { await base.end().catch(() => null); }
