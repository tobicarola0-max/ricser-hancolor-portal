/* Motor del portal: piezas compartidas, reloj de China, direcciones, dibujo de la pantalla y eventos. No contiene vistas. */
import { U } from './util.js';
import { Catalogo } from './catalogo.js';
import { Store, Sesion } from './almacen.js';
import { App, UI } from './ui.js';
import { Recorrido } from './recorrido.js';

(() => {
  const { esc, fechaHora } = U;
  const S = Store;
  const { $, $$, chip, vacio, icono } = UI;

  App.cabeceraPagina = (titulo, sub, acciones = '') => `<header class="pagina-h"><div><h1>${titulo}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${acciones ? `<div class="acciones">${acciones}</div>` : ''}</header>`;
  App.seccionHTML = (titulo, cuerpo, accion = '') => `<section class="bloque"><div class="bloque-h"><h2>${esc(titulo)}</h2>${accion}</div>${cuerpo}</section>`;
  App.tablaHTML = (cols, filas, o = {}) => (filas.length ? `<div class="tabla-w"><table class="tabla${o.apilar === false ? '' : ' apilable'}"><thead><tr>${cols.map(c => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${filas.map(f => `<tr${f.href ? ` data-href="${f.href}"` : ''}${f.clase ? ` class="${f.clase}"` : ''}>${f.celdas.map((v, i) => `<td data-l="${esc(String(cols[i]).replace(/<[^>]+>/g, ''))}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : vacio(o.vacio || 'No hay datos para mostrar.'));
  App.fueraDeHorario = () => !U.enHorario(new Date());
  /* Quién está usando el portal. Es para mostrar: la firma de cada cambio la pone el servidor */
  App.actor = () => ({ id: Sesion.rol === 'cliente' ? Sesion.contacto : Sesion.id, nombre: Sesion.nombre, rol: { coordinacion: 'Coordinación', tecnico: 'Técnico', fabrica: 'Fábrica', cliente: 'Cliente', admin_general: 'Administrador' }[Sesion.rol] });
  App.urlCaso = numero => ({ fabrica: '/fabrica/caso/', cliente: '/clientes/pedidos/', admin_general: '/admin/casos/' }[Sesion.rol] || '/coordinacion/casos/') + numero;
  /* Foto del equipo (miniatura) o un hueco cuando el modelo no tiene imagen */
  App.miniatura = (fotoOEquipo, clase = 'mini-eq') => {
    const m = typeof fotoOEquipo === 'string' ? Catalogo.porId[fotoOEquipo] : Catalogo.de(fotoOEquipo);
    return m ? `<span class="${clase}"><img src="${m.thumb}" alt="" loading="lazy"></span>` : `<span class="${clase} sin-foto">${icono('equipo')}</span>`;
  };
  App.rotuloTecnico = t => [t.nombre, t.zona].filter(Boolean).join(' · ');
  App.estrella = clienteId => (S.esPrioridad(clienteId) ? `<span class="estrella" title="Cliente prioridad">${icono('estrella')}<span>Prioridad</span></span>` : '');

  /* ---------- Hora en China: para saber cuándo avisarle al grupo de HanColor ---------- */
  App.relojChina = () => {
    const ch = U.horaChina();
    return `<span class="china ${ch.enHorario ? 'abierta' : 'cerrada'}" data-reloj-china>${icono('mundo')}<span><b>China ${ch.texto}</b> · ${ch.enHorario ? 'En horario laboral' : `Fuera de horario · abre ${U.cuando(ch.abre)}`}</span></span>`;
  };
  let chinaAbierta = U.horaChina().enHorario;
  setInterval(() => {
    $$('[data-reloj-china]').forEach(el => { el.outerHTML = App.relojChina(); });
    const ahora = U.horaChina().enHorario;
    if (ahora !== chinaAbierta) { chinaAbierta = ahora; App.pintar(); } // los avisos programados se habilitan solos
  }, 20000);

  /* ---------- Bandeja de mails (la usa HanColor: recibe los mails de Ricser) ---------- */
  App.mailsHTML = (mails, titulo, sub) => {
    const lista = mails.slice().sort((a, b) => b.fecha.localeCompare(a.fecha)), sinLeer = mails.filter(a => !a.leido).map(a => a.id);
    return App.cabeceraPagina(titulo, sub, sinLeer.length ? `<button type="button" class="btn" data-accion="leerTodas" data-ids="${sinLeer.join(',')}">Marcar como leídos</button>` : '') +
      (lista.length ? `<ul class="mails">${lista.map(a => `<li class="${a.leido ? '' : 'nuevo'}"><details data-d="${a.id}"><summary><span class="mail-a"><b>${esc(a.asunto)}</b><small>De ${esc(a.quien === 'Automático' ? 'Ricser (automático)' : 'Ricser')} · ${fechaHora(a.fecha)}</small></span>${a.leido ? '' : chip('Nuevo', 'acento')}</summary><div><p>${esc(a.cuerpo).replace(/\n/g, '<br>')}</p>${a.casoId ? `<a class="btn btn-sm" href="${App.urlCaso(a.casoId)}" data-accion="leerAviso" data-id="${a.id}">Abrir el caso</a>` : ''}</div></details></li>`).join('')}</ul>` : vacio('No hay mails.'));
  };
  App.acciones.leerAviso = el => S.leerAvisos([el.dataset.id]);
  App.acciones.leerTodas = el => S.leerAvisos(el.dataset.ids.split(','));

  /* ---------- Lo que avisa el servidor ---------- */
  const CORREO = { enviado: ['Mail enviado a HanColor', 'mail'], simulado: ['Mail a HanColor registrado. No salió: falta configurar el correo', 'mail'], error: ['El mail a HanColor no salió. Podés reintentarlo en Comunicaciones', ''] };
  S.alAvisar((tipo, dato) => {
    if (tipo === 'correo') UI.toast(CORREO[dato][0], { tono: CORREO[dato][1], ms: 6000 });
    if (tipo === 'sesion') UI.toast('Tu sesión venció.', { href: `/?volver=${encodeURIComponent(location.pathname)}`, enlace: 'Volver a ingresar', ms: 60000 });
    if (tipo === 'subida') {
      let barra = document.getElementById('subida');
      if (!dato) { if (barra) barra.remove(); return; }
      if (!barra) { barra = document.createElement('div'); barra.id = 'subida'; barra.setAttribute('role', 'status'); (document.querySelector('dialog[open]') || document.body).append(barra); }
      const p = Math.round(dato.parte * 100);
      barra.innerHTML = `<span>Subiendo ${U.plural(dato.cuantos, 'archivo', 'archivos')} · ${p} %</span><i style="width:${p}%"></i>`;
    }
  });

  /* ---------- Direcciones: cada pantalla tiene la suya, se puede guardar y compartir ---------- */
  App.leerRuta = () => {
    const [espacio = '', seccion = '', id = ''] = location.pathname.replace(/^\/+/, '').split('/');
    return { espacio, seccion, id: decodeURIComponent(id), query: Object.fromEntries(new URLSearchParams(location.search)) };
  };
  App.ir = destino => {
    if (destino !== location.pathname + location.search) history.pushState(null, '', destino);
    UI.cerrarModal();
    App.pintar();
  };

  /* ---------- Dibujo de la pantalla ---------- */
  let pagina = null, ruta = null, pintada = null, pendiente = false;
  App.pintar = () => { if (pagina && !pendiente) { pendiente = true; queueMicrotask(pintar); } };
  function pintar() {
    pendiente = false;
    ruta = App.leerRuta();
    const vista = $('#vista'), direccion = location.pathname + location.search, nueva = direccion !== pintada;
    const foco = document.activeElement && vista.contains(document.activeElement) ? document.activeElement : null;
    const marcaFoco = foco && { id: foco.id, borrador: foco.dataset.borrador, accion: foco.dataset.accion, v: foco.dataset.v, i: foco.selectionStart, f: foco.selectionEnd };
    const abiertos = nueva ? null : new Map($$('details[data-d]', vista).map(d => [d.dataset.d, d.open]));
    const y = window.scrollY;
    pagina.marco(ruta);
    vista.innerHTML = pagina.html(ruta);
    UI.restaurar(vista);
    if (abiertos) $$('details[data-d]', vista).forEach(d => { if (abiertos.has(d.dataset.d)) d.open = abiertos.get(d.dataset.d); });
    document.title = `${pagina.titulo} · Ricser`;
    if (nueva) {
      window.scrollTo(0, 0);
      if (pintada !== null) vista.focus({ preventScroll: true });
      pintada = direccion;
    } else {
      window.scrollTo(0, y);
      if (marcaFoco) {
        const el = (marcaFoco.id && document.getElementById(marcaFoco.id)) || (marcaFoco.borrador && $(`[data-borrador="${marcaFoco.borrador}"]`, vista)) || (marcaFoco.accion && $(`[data-accion="${marcaFoco.accion}"]${marcaFoco.v ? `[data-v="${marcaFoco.v}"]` : ''}`, vista));
        if (el) { el.focus({ preventScroll: true }); try { if (marcaFoco.i != null) el.setSelectionRange(marcaFoco.i, marcaFoco.f); } catch { /* el control no tiene cursor */ } }
      }
    }
    Recorrido.activar(vista);
  }

  /* ---------- Eventos ---------- */
  /* Mientras se espera al servidor, el mismo botón no se puede tocar dos veces */
  const enCurso = new Set();
  function esperar(clave, el, pedido) {
    if (!pedido || typeof pedido.then !== 'function') return;
    enCurso.add(clave);
    const botones = el.matches('form') ? $$('button:not([type="button"])', el) : [el];
    botones.forEach(b => { b.setAttribute('aria-busy', 'true'); if ('disabled' in b) b.disabled = true; });
    pedido.catch(e => { console.error(e); UI.toast('Algo falló en el portal. Recargá la página y probá de nuevo.'); }).finally(() => {
      enCurso.delete(clave);
      botones.forEach(b => { b.removeAttribute('aria-busy'); if ('disabled' in b) b.disabled = false; });
    });
  }
  const claveDe = (tipo, el) => tipo + JSON.stringify(Object.assign({}, el.dataset));
  /* Lo que se perdería al irse: un presupuesto a medio escribir, fotos elegidas sin subir o una acción en camino */
  App.pendiente = () => S.hayBorradores() || enCurso.size > 0 || Object.values(App.archivos).some(l => l.length > 0);

  function escuchar() {
    S.suscribir(App.pintar);
    window.addEventListener('popstate', () => { UI.cerrarModal(); App.pintar(); });
    window.addEventListener('resize', () => Recorrido.activar($('#vista')));
    /* Al día con lo que cargan los demás: cada tanto y al volver a la pestaña */
    let ultima = Date.now();
    const alDia = () => { if (document.visibilityState === 'visible' && Date.now() - ultima > 8000) { ultima = Date.now(); S.sincronizar(); } };
    setInterval(() => { if (Date.now() - ultima > 40000) alDia(); }, 5000);
    document.addEventListener('visibilitychange', alDia);
    window.addEventListener('focus', alDia);
    /* Tocar un teléfono o un mail no cierra la página, pero Chrome pregunta igual que si se cerrara */
    let llamada = 0;
    window.addEventListener('beforeunload', e => { if (!App.saliendo && Date.now() - llamada > 1000 && App.pendiente()) e.preventDefault(); });
    /* Un alta que se cierra sin crear queda descartada, con las fotos que se habían elegido */
    document.addEventListener('close', e => { if (e.target.id === 'modal') UI.limpiar('alta'); }, true);
    document.addEventListener('click', e => {
      const accion = e.target.closest('[data-accion]');
      if (accion) {
        const fn = App.acciones[accion.dataset.accion], k = claveDe('a', accion);
        if (enCurso.has(k)) { e.preventDefault(); return; }
        if (fn) esperar(k, accion, fn(accion, e));
        if (!accion.matches('a[href]')) return;
      }
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest('a[href]');
      if (a) {
        if (/^(tel|mailto):$/.test(a.protocol)) llamada = Date.now();
        /* Dentro del mismo espacio se cambia de pantalla sin recargar */
        if (a.target || a.hasAttribute('download') || a.origin !== location.origin || a.pathname.split('/')[1] !== location.pathname.split('/')[1]) return;
        e.preventDefault();
        App.ir(a.pathname + a.search);
        return;
      }
      const fila = e.target.closest('tr[data-href]');
      if (fila && !e.target.closest('button,input,select,label') && !String(window.getSelection())) App.ir(fila.dataset.href);
    });
    document.addEventListener('submit', e => {
      const f = e.target.closest('form[data-form]');
      if (!f) return;
      e.preventDefault();
      const k = claveDe('f', f);
      if (enCurso.has(k)) return;
      const error = $('[data-error]', f);
      if (error) error.textContent = '';
      esperar(k, f, App.formularios[f.dataset.form](f, e));
    });
    const anotar = el => {
      if (el.dataset.borrador) { if (el.type === 'checkbox') App.borradores[el.dataset.borrador] = el.checked; else if (el.type !== 'radio' || el.checked) App.borradores[el.dataset.borrador] = el.value; }
      if (el.dataset.renglon) UI.anotarRenglon(el);
    };
    document.addEventListener('input', e => {
      anotar(e.target);
      const fn = e.target.dataset.entrada && App.entradas[e.target.dataset.entrada];
      if (fn) fn(e.target, e);
    });
    document.addEventListener('change', e => {
      if (e.target.dataset.archivos) return UI.recibirArchivos(e.target);
      anotar(e.target);
      const fn = e.target.dataset.cambio && App.cambios[e.target.dataset.cambio];
      if (fn) fn(e.target, e);
    });
    /* Si este navegador no sabe mostrar lo elegido (un HEIC en Windows), queda el ícono. Si se puede subir o no, lo dice al guardar */
    document.addEventListener('error', e => {
      if (e.target.matches && e.target.matches('.pendientes img, .pendientes video')) e.target.outerHTML = `<span class="adj-doc">${icono(e.target.matches('video') ? 'video' : 'camara')}Sin vista previa</span>`;
    }, true);
    document.addEventListener('toggle', e => {
      const d = e.target;
      if (d.open && d.closest('.mails')) { const a = S.db.comunicaciones.find(x => x.id === d.dataset.d); if (a && !a.leido) S.leerAvisos([a.id]); }
    }, true);
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { const f = e.target.closest && e.target.closest('form[data-form]'); if (f) { e.preventDefault(); f.requestSubmit(); } }
    });
  }

  /* pagina: { titulo, marco(ruta), html(ruta) } */
  App.iniciar = p => { pagina = p; escuchar(); App.pintar(); };
})();
