/* Enciende el portal para quien ingresó: arma el marco de su espacio y carga solo las pantallas de ese rol.
   Los datos llegan con la página, ya recortados por la base. */
import { U } from './util.js';
import { Catalogo } from './catalogo.js';
import { Sesion, Store } from './almacen.js';
import { App, UI } from './ui.js';
import './nucleo.js';

const { esc } = U;
const VISTAS = {
  coordinacion: () => Promise.all([import('./vistas/coordinacion.js'), import('./vistas/taller.js'), import('./vistas/taller-trabajo.js'), import('./vistas/datos.js'), import('./vistas/alta.js'), import('./vistas/fallas.js')]),
  tecnico: () => import('./vistas/tecnicos.js'),
  fabrica: () => import('./vistas/fabrica.js'),
  cliente: () => import('./vistas/clientes.js'),
  admin_general: () => Promise.all([import('./vistas/admin.js'), import('./vistas/supervision.js')]),
};
const ESPACIO = { coordinacion: ['coordinacion', 'Coordinación'], tecnico: ['tecnicos', 'Técnicos'], fabrica: ['fabrica', 'Garantías HanColor'], cliente: ['clientes', 'Portal de clientes'], admin_general: ['admin', 'Administrador General'] };

const flota = () => `<footer class="pie"><div class="flota" aria-label="Equipos HanColor"><div class="flota-pista">${[0, 1].map(v => `<ul${v ? ' aria-hidden="true"' : ''}>${Catalogo.lista.map(m => `<li><img src="${m.thumb}" alt="" loading="lazy"><span>${esc(m.nombre)}</span></li>`).join('')}</ul>`).join('')}</div></div>
  <div class="pie-fila"><img src="/assets/marca/ricser-logo-blanco.webp" alt="Ricser Printers &amp; Plotters" width="720" height="181"><p>Importadores directos y exclusivos de HanColor.</p></div></footer>`;

function armar(raiz, espacio, titulo) {
  const rol = Sesion.rol, conCampana = rol === 'coordinacion' || rol === 'fabrica';
  raiz.className = rol === 'cliente' ? 'publico' : '';
  raiz.innerHTML = `<a class="saltar" href="#vista">Ir al contenido</a>
    <header class="top"><a class="marca" href="/${espacio}" aria-label="Ricser, ${titulo}"><img src="/assets/marca/ricser-logo-blanco.webp" alt="Ricser" width="720" height="181"><span>${titulo}</span></a>
      <div class="top-der">
        ${rol === 'coordinacion' ? `<button type="button" id="buscar-global" class="buscar-global" data-accion="buscar" aria-label="Buscar cliente">${UI.icono('buscar')}<span>Buscar cliente</span><kbd>Ctrl K</kbd></button>` : ''}
        ${conCampana ? `<a id="campana" class="campana" href="${rol === 'fabrica' ? '/fabrica/avisos' : '/coordinacion/comunicaciones'}"></a>` : ''}
        <p class="sesion-quien"><b>${esc(Sesion.nombre)}</b><span>${esc(rol === 'cliente' ? (Store.cliente(Sesion.empresa) || {}).nombre : Sesion.puesto || titulo)}</span></p>
        <button type="button" class="salir" data-accion="salir">${UI.icono('salir')}<span>Salir</span></button>
      </div></header>
    <main id="vista" tabindex="-1"></main>${rol === 'cliente' ? flota() : ''}
    <dialog id="modal" aria-labelledby="m-t"></dialog><div id="toasts" popover="manual" role="status" aria-live="polite"></div>`;
  raiz.querySelector('.saltar').addEventListener('click', e => { e.preventDefault(); document.getElementById('vista').focus(); });
}

/* La campana: novedades internas de la cartera (Coordinación) o mails de Ricser (HanColor) */
function marco() {
  const campana = document.getElementById('campana');
  if (!campana) return;
  const n = Sesion.rol === 'fabrica' ? Store.db.comunicaciones.filter(w => !w.leido).length : Store.db.novedades.filter(x => !x.leido && x.coordinadorId === Sesion.id).length;
  campana.setAttribute('aria-label', `${Sesion.rol === 'fabrica' ? 'Mails de Ricser' : 'Novedades'}: ${n} sin leer`);
  campana.innerHTML = UI.icono('campana') + (n ? `<em class="mono">${n}</em>` : '');
}

App.acciones.salirIgual = async () => {
  await fetch('/api/salir', { method: 'POST' }).catch(() => null);
  App.saliendo = true; // ya decidió irse: el navegador no tiene que preguntar de nuevo
  location.assign('/'); // recarga completa: no queda nada de esta persona en la memoria
};
/* Si hay algo sin guardar se pregunta antes de cerrar la sesión: arrepentirse tiene que dejar todo como estaba */
App.acciones.salir = () => {
  if (!App.pendiente()) return App.acciones.salirIgual();
  UI.modal({ titulo: '¿Salís sin guardar?', cuerpo: () => `<div class="apilado"><p>Hay cambios o fotos que todavía no se guardaron. Si salís ahora, se pierden.</p>
    <div class="dos-botones"><button type="button" class="btn btn-p" data-accion="cerrarModal" autofocus>Volver</button><button type="button" class="btn" data-accion="salirIgual">Salir igual</button></div></div>` });
};

let encendido = false;
export async function arrancar(raiz, sesion, entrega) {
  if (encendido) return;
  encendido = true;
  Object.assign(Sesion, sesion);
  App.estado = { coord: sesion.id, tecnico: sesion.id, contacto: sesion.contacto };
  Store.recibir(entrega);
  const [espacio, titulo] = ESPACIO[sesion.rol];
  await VISTAS[sesion.rol]();
  armar(raiz, espacio, titulo);
  if (sesion.rol === 'coordinacion') document.addEventListener('keydown', e => {
    const escribiendo = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !escribiendo && !document.getElementById('modal').open)) { e.preventDefault(); App.acciones.buscar(); }
  });
  App.iniciar({ titulo, marco, html: ruta => App.vistas[espacio](ruta) });
}
