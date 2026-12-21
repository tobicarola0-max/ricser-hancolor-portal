/* Carga las cuentas iniciales en Supabase:  npm run db:seed
   Necesita NEXT_PUBLIC_SUPABASE_URL y la clave del servidor (SUPABASE_SERVICE_ROLE_KEY o SUPABASE_SECRET_KEY), en .env.local.
   · Si la base está vacía: crea las cuentas del equipo de Ricser y de HanColor. Ningún cliente ni caso: los clientes los carga
     Coordinación (uno por uno o con el Excel de Nexa) y sus cuentas las crea el Administrador General.
   · Si ya tiene datos: no toca nada. Con --claves renueva y muestra las claves de las cuentas.
   Las claves se generan al azar, una por persona, y no quedan en el repositorio: se muestran acá y en credenciales-de-prueba.txt.
   Los clientes y casos de ejemplo (ejemplos: true) son solo para las pruebas automáticas. */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { armarHistoria, CUENTAS, EQUIPO, type Cuenta, type Foto, type Ids } from './semilla.ts';
import { filasParaCargar, ORDEN_DE_CARGA, type Fila } from '../servidor/traductor.ts';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const DOMINIO = process.env.SEED_DOMINIO || 'ricser.example'; // no existe: estas cuentas no reciben mails
export const correoDe = (usuario: string) => `${usuario}@${DOMINIO}`;
const PALABRAS = 'tinta rollo cinta nube faro lienzo mesa rodillo papel trazo color marco letra imprenta taller plotter cabezal relieve brillo mate corte borde hilo tela vinilo sello tren barco monte playa rio lluvia viento sol luna campo bosque puente ruta plaza norte sur fuego piedra arena madera metal vidrio cobre plata fuerte claro firme suave largo justo nuevo rapido'.split(' ');
/* Para probar en una computadora: una sola clave, fácil de escribir, para todas las cuentas */
export const claveSimple = () => `${PALABRAS[randomInt(PALABRAS.length)]}-${PALABRAS[randomInt(PALABRAS.length)]}-${randomInt(10, 100)}`;
const claveNueva = () => `${Array.from({ length: 4 }, () => PALABRAS[randomInt(PALABRAS.length)]).join('-')}-${randomInt(10, 100)}`;

type Resultado = { credenciales: { nombre: string; rol: string; correo: string; clave: string }[]; casos: number; nuevo: boolean };

export async function sembrar(s: SupabaseClient, o: { clave?: string; soloClaves?: boolean; ejemplos?: boolean; avisar?: (t: string) => void } = {}): Promise<Resultado> {
  const decir = o.avisar ?? (() => {});
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const seguro = async (que: string, p: PromiseLike<any>) => { const { data, error } = await p; if (error) throw new Error(`${que}: ${error.message}`); return data; };
  const { data: hay, error } = await s.from('profiles').select('id, email').limit(200);
  if (error) throw new Error(/relation|schema cache|find the table/i.test(error.message) ? 'La base todavía no tiene las tablas: corré antes "npm run db:migrar".' : error.message);

  const credenciales: Resultado['credenciales'] = [], ids: Ids = {};
  if (hay?.length) {
    if (!o.soloClaves) return { credenciales, casos: 0, nuevo: false };
    for (const c of CUENTAS) {
      const p = hay.find(x => x.email === correoDe(c.usuario));
      if (!p) continue;
      const clave = o.clave || claveNueva();
      await seguro(c.nombre, s.auth.admin.updateUserById(p.id, { password: clave }));
      credenciales.push({ nombre: c.nombre, rol: c.rol, correo: correoDe(c.usuario), clave });
    }
    return { credenciales, casos: 0, nuevo: false };
  }

  const cuentas = o.ejemplos ? CUENTAS : EQUIPO;
  decir('Creando las cuentas…');
  for (const c of cuentas) {
    const clave = o.clave || claveNueva();
    const { user } = await seguro(`Cuenta de ${c.nombre}`, s.auth.admin.createUser({ email: correoDe(c.usuario), password: clave, email_confirm: true }));
    ids[c.clave] = user!.id;
    credenciales.push({ nombre: c.nombre, rol: c.rol, correo: correoDe(c.usuario), clave });
  }

  const perfil = (c: Cuenta, cliente: string | null) => ({ id: ids[c.clave], role: c.rol, full_name: c.nombre, email: correoDe(c.usuario), position: c.puesto ?? '', phone: c.telefono ?? '', zone: c.zona ?? '', client_id: cliente, coordinator_id: c.coordinador ? ids[c.coordinador] : null });
  const cargar = (tabla: string, lista: Fila[]) => (lista.length ? seguro(tabla, s.from(tabla).insert(lista)) : null);
  /* Primero el equipo: los técnicos dependen de un coordinador */
  await cargar('profiles', cuentas.filter(c => ['admin_general', 'coordinacion', 'fabrica'].includes(c.rol)).map(c => perfil(c, null)));
  await cargar('profiles', cuentas.filter(c => c.rol === 'tecnico').map(c => perfil(c, null)));
  if (!o.ejemplos) return { credenciales, casos: 0, nuevo: true };

  decir('Subiendo las fotos de prueba…');
  const fotos: Foto[] = [];
  for (const [i, f] of ['plotter-subli-4', 'cama-plana-uv-2513-frente', 'dtf-uv-60'].entries()) {
    const datos = await readFile(`${RAIZ}/public/assets/equipos/${f}.webp`), ruta = `casos/prueba/foto-${i + 1}.webp`;
    await seguro('Foto', s.storage.from('evidencia').upload(ruta, datos, { contentType: 'image/webp', upsert: true }));
    fotos.push({ nombre: `foto-del-repuesto-${i + 1}.webp`, tipo: 'foto', mime: 'image/webp', tamano: datos.length, ruta });
  }

  decir('Armando los casos…');
  const { db } = armarHistoria(ids, correoDe, fotos);
  const filas = filasParaCargar(db);

  /* Después las empresas de ejemplo y por último sus usuarios */
  await cargar('clients', filas.clients);
  const contactos = db.contactos as Fila[];
  await cargar('profiles', CUENTAS.filter(c => c.rol === 'cliente').map(c => perfil(c, contactos.find(p => p.cuentaId === ids[c.clave])!.clienteId)));
  filas.client_contacts.forEach(f => { f.profile_id = contactos.find(p => p.id === f.id)?.cuentaId || null; });
  /* Cada archivo tiene una sola ruta: las fotos repetidas se copian */
  const usadas = new Set<string>();
  for (const a of filas.case_attachments) {
    if (usadas.has(a.storage_path)) { const copia = a.storage_path.replace(/\.webp$/, `-${a.id.slice(0, 8)}.webp`); await seguro('Foto', s.storage.from('evidencia').upload(copia, await readFile(`${RAIZ}/public/assets/equipos/${['plotter-subli-4', 'cama-plana-uv-2513-frente', 'dtf-uv-60'][Number(a.storage_path.match(/foto-(\d)/)![1]) - 1]}.webp`), { contentType: 'image/webp', upsert: true })); a.storage_path = copia; }
    usadas.add(a.storage_path);
  }
  for (const tabla of ORDEN_DE_CARGA.filter(t => t !== 'clients')) await cargar(tabla, filas[tabla] ?? []);

  /* La numeración sigue desde el último caso cargado */
  const ultimos = new Map<string, number>();
  const anotar = (kind: string, n: string) => { const m = n.match(/-(\d{4})-(\d+)$/); if (m) { const k = `${kind}:${m[1]}`; ultimos.set(k, Math.max(ultimos.get(k) ?? 0, Number(m[2]))); } };
  filas.cases.forEach(c => { anotar('caso', c.number); if (c.order_number) anotar('pedido', c.order_number); c.workshop?.presupuestos?.forEach((p: Fila) => anotar('presupuesto', p.numero)); });
  await cargar('counters', [...ultimos].map(([k, last]) => { const [kind, year] = k.split(':'); return { kind, year: Number(year), last }; }));
  return { credenciales, casos: filas.cases.length, nuevo: true };
}

const ROL: Record<string, string> = { admin_general: 'Administrador General', coordinacion: 'Coordinación', tecnico: 'Técnico', fabrica: 'Fábrica (HanColor)', cliente: 'Cliente' };
export const tabla = (c: Resultado['credenciales'], conClave = true) => {
  const filas = [['Perfil', 'Nombre', 'Mail', 'Clave'], ...c.map(x => [ROL[x.rol], x.nombre, x.correo, x.clave])].map(f => (conClave ? f : f.slice(0, 3))), anchos = filas[0].map((_, i) => Math.max(...filas.map(f => f[i].length)));
  return filas.map((f, n) => f.map((x, i) => x.padEnd(anchos[i])).join('  ').trimEnd() + (n ? '' : `\n${anchos.map(a => '-'.repeat(a)).join('  ')}`)).join('\n');
};
/* Las cuentas del portal local, con una sola clave para todas */
export const hojaLocal = (c: Resultado['credenciales'], url: string) => `Cuentas para probar el portal en esta computadora: ${url}\n\nClave, la misma para todas:  ${c[0]?.clave ?? ''}\n\n${tabla(c, false)}\n`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const f of ['.env.local', '.env']) if (existsSync(RAIZ + f)) process.loadEnvFile(RAIZ + f);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL, clave = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !clave) { console.error('Faltan NEXT_PUBLIC_SUPABASE_URL y la clave del servidor en .env.local. Traelas con: vercel env pull .env.local'); process.exit(1); }
  try {
    const s = createClient(url, clave, { auth: { persistSession: false, autoRefreshToken: false } });
    const r = await sembrar(s, { clave: process.env.SEED_PASSWORD, soloClaves: process.argv.includes('--claves'), avisar: t => console.log(t) });
    if (!r.credenciales.length) console.log('La base ya tiene datos: no se cargó nada. Para renovar las claves de prueba: npm run db:seed -- --claves');
    else {
      const t = tabla(r.credenciales);
      await writeFile(`${RAIZ}credenciales-de-prueba.txt`, `Portal de Servicio Técnico de Ricser · cuentas iniciales\nGeneradas el ${new Date().toLocaleString('es-AR')}\n\n${t}\n\nEl equipo tiene mails de prueba: en Administrador General → Usuarios → Editar, cambiá cada uno por el mail real y mandá\n«Enlace para la clave». La cuenta de HanColor lleva un nombre de prueba.\n`);
      console.log(`\n${r.nuevo ? 'Listo: el equipo quedó cargado, sin clientes.' : 'Claves renovadas.'} También quedaron en credenciales-de-prueba.txt (no se sube a git).\n\n${t}\n`);
    }
  } catch (e) { console.error(`No se pudo completar: ${(e as Error).message}`); process.exit(1); }
}
