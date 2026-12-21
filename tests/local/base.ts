/* Postgres de verdad (PGlite, compilado a WebAssembly) preparado como un proyecto de Supabase: mismos roles, mismos
   permisos por defecto y los esquemas auth y storage con lo que usa el portal. Solo para pruebas y para ver el portal
   en la computadora sin cuenta de Supabase: no forma parte de lo que se publica. */
import { PGlite } from '@electric-sql/pglite';
import type { Transaction } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const MIGRACIONES = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url));

/* "dueno" hace de rol postgres de Supabase: no es superusuario, así se detecta lo que allá no estaría permitido */
const ENTORNO = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role dueno nologin createdb createrole bypassrls;
grant anon, authenticated, service_role to dueno;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(), email text unique, encrypted_password text not null default '', email_confirmed_at timestamptz,
  raw_app_meta_data jsonb not null default '{}', raw_user_meta_data jsonb not null default '{}', banned_until timestamptz,
  recovery_token text not null default '', recovery_sent_at timestamptz, last_sign_in_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id), refresh_token text unique not null, created_at timestamptz not null default now(), revoked boolean not null default false);
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant usage on schema auth to anon, authenticated, service_role, dueno;
grant references on auth.users to dueno;

create schema storage;
create table storage.buckets (id text primary key, name text not null unique, public boolean default false, file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now());
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text, owner_id text, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now(), unique (bucket_id, name));
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role, dueno;
grant all on all tables in schema storage to anon, authenticated, service_role, dueno;

grant usage on schema public to anon, authenticated, service_role;
grant all on schema public to dueno;
grant create on database postgres to dueno;
alter default privileges for role dueno in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role dueno in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges for role dueno in schema public grant all on sequences to anon, authenticated, service_role;
`;

export async function migraciones(): Promise<{ archivo: string; sql: string }[]> {
  const archivos = (await readdir(MIGRACIONES)).filter(f => f.endsWith('.sql')).sort();
  return Promise.all(archivos.map(async archivo => ({ archivo, sql: await readFile(MIGRACIONES + archivo, 'utf8') })));
}

export async function crearBase(carpeta?: string): Promise<PGlite> {
  const db = new PGlite(carpeta);
  const { rows } = await db.query<{ hay: boolean }>(`select exists (select 1 from pg_namespace where nspname = 'auth') as hay`), todas = await migraciones();
  let hechas = new Set<string>();
  if (rows[0].hay) { // carpeta de otra corrida: se aplican solo los cambios nuevos, sin tocar los datos
    const { rows: [t] } = await db.query<{ anota: boolean }>(`select to_regclass('local.migraciones') is not null as anota`);
    hechas = new Set(t.anota ? (await db.query<{ archivo: string }>('select archivo from local.migraciones')).rows.map(r => r.archivo) : todas.map(m => m.archivo).filter(a => a < '20261218')); // antes no se anotaban
  } else await db.exec(ENTORNO);
  await db.exec('set role dueno');
  for (const { archivo, sql } of todas.filter(m => !hechas.has(m.archivo))) {
    try { await db.exec(sql); } catch (e) { throw new Error(`${archivo}: ${(e as Error).message}${(e as { where?: string }).where ? `\n${(e as { where?: string }).where}` : ''}`); }
  }
  await db.exec('reset role');
  if (carpeta) {
    await db.exec('create schema if not exists local; create table if not exists local.migraciones (archivo text primary key)');
    await db.query('insert into local.migraciones select unnest($1::text[]) on conflict do nothing', [todas.map(m => m.archivo)]);
  }
  return db;
}

/* Corre consultas como las correría la API de Supabase: con el rol y la sesión de esa persona */
export type Identidad = { rol: 'anon' | 'authenticated' | 'service_role'; id?: string };
export const como = <T>(db: PGlite, quien: Identidad, hacer: (tx: Transaction) => Promise<T>): Promise<T> => db.transaction(async tx => {
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(quien.id ? { sub: quien.id, role: quien.rol } : { role: quien.rol })]);
  await tx.exec(`set local role ${quien.rol}`);
  return hacer(tx);
});
