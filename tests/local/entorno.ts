/* Levanta todo para las pruebas: base en memoria, API de Supabase y el portal compilado (next build antes).
   Carga los clientes y casos de ejemplo; con soloEquipo, la base queda como arranca el portal real. */
import type { PGlite } from '@electric-sql/pglite';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.ts';
import { CLAVES, servirSupabase, type Supabase } from './servidor.ts';
import { correoDe, sembrar } from '../../scripts/seed.ts';

const RAIZ = fileURLToPath(new URL('../..', import.meta.url));
export const CLAVE = 'clave-de-prueba-larga';
export type Entorno = { url: string; db: PGlite; sb: Supabase; servicio: SupabaseClient; correo: (u: string) => string; registro: string[]; cerrar: () => Promise<void> };

const puertoLibre = () => new Promise<number>(ok => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });

export async function levantar(o: { vence?: number; sinDatos?: boolean; soloEquipo?: boolean; env?: Record<string, string> } = {}): Promise<Entorno> {
  const carpeta = await mkdtemp(join(tmpdir(), 'ricser-'));
  const db = await crearBase(), sb = await servirSupabase(db, { carpeta, vence: o.vence });
  const servicio = createClient(sb.url, CLAVES.servidor, { auth: { persistSession: false, autoRefreshToken: false } });
  if (!o.sinDatos) await sembrar(servicio, { clave: CLAVE, ejemplos: !o.soloEquipo });
  const puerto = await puertoLibre(), registro: string[] = [];
  /* Las pruebas no heredan ninguna credencial de esta computadora */
  const limpio = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC|CLAUDE|SUPABASE|NEXT_PUBLIC|POSTGRES|RESEND|EMAIL|VERCEL)_/.test(k)));
  const next = spawn(process.execPath, [`${RAIZ}node_modules/next/dist/bin/next`, 'start', '--port', String(puerto), '--hostname', '127.0.0.1'], { cwd: RAIZ,
    env: { ...limpio, NODE_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: sb.url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: CLAVES.publica, SUPABASE_SECRET_KEY: CLAVES.servidor, ...o.env } });
  next.stdout.on('data', d => registro.push(String(d))); next.stderr.on('data', d => registro.push(String(d)));
  const url = `http://127.0.0.1:${puerto}`;
  for (let i = 0; ; i++) { try { if ((await fetch(url)).ok) break; } catch { /* todavía no */ } if (i > 100) throw new Error(`El portal no arrancó:\n${registro.join('')}`); await new Promise(r => setTimeout(r, 150)); }
  return { url, db, sb, servicio, correo: correoDe, registro, cerrar: async () => { next.kill(); await sb.cerrar(); await db.close(); await rm(carpeta, { recursive: true, force: true }); } };
}
