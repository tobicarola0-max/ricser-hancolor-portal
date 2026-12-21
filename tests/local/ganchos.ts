/* Permite probar en Node los archivos del servidor que escribe para Next: resuelve los import sin extensión y "server-only". */
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(nombre, contexto, seguir) {
    if (nombre === 'server-only') return { url: 'data:text/javascript,', shortCircuit: true };
    if (/^\.\.?\//.test(nombre) && !/\.\w+$/.test(nombre) && contexto.parentURL?.startsWith('file:')) { const u = new URL(`${nombre}.ts`, contexto.parentURL); if (existsSync(fileURLToPath(u))) return { url: u.href, shortCircuit: true }; }
    return seguir(nombre, contexto);
  },
});
