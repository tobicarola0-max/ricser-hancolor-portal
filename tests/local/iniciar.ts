/* npm run local → abre el portal en http://localhost:3000 con una base en esta computadora, sin cuenta de Supabase. Arranca como
   el portal real: con el equipo cargado y sin clientes.
   Los datos quedan en la carpeta .local (no se sube a git): borrala para empezar de cero. */
import { createClient } from '@supabase/supabase-js';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.ts';
import { CLAVES, servirSupabase } from './servidor.ts';
import { claveSimple, hojaLocal, sembrar } from '../../scripts/seed.ts';

const RAIZ = fileURLToPath(new URL('../..', import.meta.url)), LOCAL = `${RAIZ}.local/`, CREDENCIALES = `${LOCAL}credenciales.txt`;
const puerto = process.env.PORT ?? '3000';
await mkdir(`${LOCAL}archivos`, { recursive: true });
console.log('Preparando la base local…');
const db = await crearBase(`${LOCAL}base`);
const sb = await servirSupabase(db, { puerto: 54321, carpeta: `${LOCAL}archivos`, llave: `${LOCAL}llave.pem` });
const r = await sembrar(createClient(sb.url, CLAVES.servidor, { auth: { persistSession: false } }), { clave: process.env.SEED_PASSWORD || claveSimple(), avisar: t => console.log(t) });
if (r.nuevo) await writeFile(CREDENCIALES, hojaLocal(r.credenciales, `http://localhost:${puerto}`));
console.log(`\n${existsSync(CREDENCIALES) ? await readFile(CREDENCIALES, 'utf8') : ''}\n\nPortal: http://localhost:${puerto}   ·   Ctrl+C para cortar\n`);
const next = spawn(process.execPath, [`${RAIZ}node_modules/next/dist/bin/next`, 'dev', '--port', puerto], { cwd: RAIZ, stdio: 'inherit',
  env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: sb.url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: CLAVES.publica, SUPABASE_SECRET_KEY: CLAVES.servidor } });
const cortar = async () => { next.kill(); await sb.cerrar(); await db.close(); process.exit(0); };
process.on('SIGINT', cortar); process.on('SIGTERM', cortar); next.on('exit', cortar);
