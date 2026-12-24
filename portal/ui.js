/* Componentes compartidos y registro de eventos. Las vistas registran sus acciones en App. */
import { U } from './util.js';
import { Store } from './almacen.js';

export const App = { acciones: {}, formularios: {}, entradas: {}, cambios: {}, vistas: {}, borradores: {}, archivos: {}, renglones: {}, estado: {} };

export const UI = (() => {
  const { esc } = U;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const TRAZOS = {
    buscar: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>',
    campana: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
    mas: '<path d="M12 5v14M5 12h14"/>',
    volver: '<path d="M19 12H5m6-6-6 6 6 6"/>',
    ir: '<path d="m9 6 6 6-6 6"/>',
    camara: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.500"/>',
    clip: '<path d="m20 11-8.500 8.500a5 5 0 0 1-7-7L13 4a3.300 3.300 0 0 1 4.700 4.700l-8.500 8.500a1.700 1.700 0 0 1-2.400-2.400L14 7.500"/>',
    video: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3z"/>',
    archivo: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6"/>',
    telefono: '<path d="M5 4h4l2 5-2.500 1.500a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    mapa: '<path d="M12 21s7-6.200 7-11.500A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
    copiar: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>',
    ok: '<path d="m5 12.500 4.500 4.500L19 7"/>',
    no: '<path d="M6 6l12 12M18 6 6 18"/>',
    candado: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    reloj: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.500 2"/>',
    inicio: '<path d="m4 11 8-7 8 7v9h-5v-6H9v6H4z"/>',
    lista: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.010M4 12h.010M4 18h.010"/>',
    equipo: '<rect x="3" y="7" width="18" height="9" rx="1.500"/><path d="M6 16v4M18 16v4M7 11h7"/>',
    camion: '<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
    ruta: '<circle cx="6" cy="18" r="2.500"/><circle cx="18" cy="6" r="2.500"/><path d="M8.500 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.500"/>',
    usuario: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.500-6 8-6s7 2 8 6"/>',
    salir: '<path d="M14 4H5v16h9M10 12h11m-4-4 4 4-4 4"/>',
    factura: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
    whatsapp: '<path d="M4.500 19.500 5.700 16A8 8 0 1 1 8.300 18.400z"/><path d="M9.200 8.600c.2 3.100 2.600 5.700 5.700 6.100l1-1.300-1.900-.9-.8.800a4.200 4.200 0 0 1-2.400-2.400l.8-.8-.9-1.900z"/>',
    estrella: '<path d="m12 3.200 2.700 5.500 6 .9-4.400 4.200 1.100 6L12 16.900l-5.400 2.900 1.100-6-4.400-4.200 6-.9z"/>',
    alerta: '<path d="M12 3.500 2.500 20h19z"/><path d="M12 10v4.500M12 17.300v.1"/>',
    grafico: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
    herramienta: '<path d="M20.600 7.300a4.800 4.800 0 0 1-6.300 5L6.600 20a2 2 0 0 1-2.800-2.800l7.700-7.700a4.800 4.800 0 0 1 5-6.300l-2.800 2.800.5 2.300 2.300.5z"/>',
    brillo: '<path d="M12 3.500 13.800 9 19.500 11l-5.700 2L12 18.500 10.200 13 4.500 11l5.700-2zM19 16.500v4M17 18.500h4"/>',
    mundo: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.500 2.600 3.800 5.600 3.800 9s-1.300 6.400-3.800 9c-2.500-2.600-3.800-5.600-3.800-9S9.500 5.600 12 3z"/>',
  };
  const icono = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${TRAZOS[n] || ''}</svg>`;

  const chip = (texto, tono = 'neutro') => `<span class="chip t-${tono}">${esc(texto)}</span>`;
  const estado = c => { const e = Store.estadoInfo(c); return chip(e.texto, e.tono); };
  const prioridad = p => `<span class="prio prio-${p}">${Store.PRIORIDADES[p]}</span>`;
  const mono = s => `<span class="mono">${esc(s)}</span>`;
  const kv = pares => `<dl class="kv">${pares.filter(Boolean).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v === '' || v == null ? '—' : v}</dd></div>`).join('')}</dl>`;
  const vacio = (texto, accion = '') => `<div class="vacio"><p>${esc(texto)}</p>${accion}</div>`;

  const pasos = (lista, actual, malo) => `<ol class="pasos" style="--n:${lista.length}" data-actual="${esc(`Etapa ${actual + 1} de ${lista.length} · ${lista[actual] || ''}`)}">${lista.map((p, i) => `<li class="${i < actual ? 'hecho' : i === actual ? (malo ? 'malo' : 'actual') : ''}"${i === actual ? ' aria-current="step"' : ''}><span>${esc(p)}</span></li>`).join('')}</ol>`;

  /* ---------- Archivos adjuntos ---------- */
  const registro = new Map(); // id -> adjunto, para abrir el visor
  /* Lo que se está por subir se ve desde la memoria; lo ya guardado, desde el portal (que controla el permiso) */
  const src = a => a.url || '';
  const NOMBRE_TIPO = { foto: 'Foto', video: 'Video', pdf: 'PDF' };
  const adjuntos = (lista, o = {}) => {
    if (!lista.length) return `<p class="nada">${esc(o.vacio || 'Sin archivos.')}</p>`;
    return `<ul class="adjuntos">${lista.map(a => {
      registro.set(a.id, a);
      return `<li><button type="button" class="adj-v" data-accion="verAdjunto" data-id="${a.id}" aria-label="Abrir ${esc(a.nombre)}">
          ${a.tipo === 'pdf' ? `<span class="adj-doc">${icono('archivo')}PDF</span>` : a.tipo === 'video' ? `<video src="${esc(src(a))}" muted preload="metadata"></video>` : `<img src="${esc(src(a))}" alt="" loading="lazy">`}
        </button>
        <span class="adj-n" title="${esc(a.nombre)}">${esc(a.nombre)}</span>
        <small>${NOMBRE_TIPO[a.tipo]}${o.sinAutor ? '' : ' · ' + esc(a.quien || '')} · ${U.fecha(a.fecha)}</small>
        ${o.extra ? o.extra(a) : ''}</li>`;
    }).join('')}</ul>`;
  };
  App.acciones.verAdjunto = el => {
    const a = registro.get(el.dataset.id);
    if (!a) return;
    const media = a.tipo === 'pdf'
      ? `<iframe src="${esc(src(a))}" title="${esc(a.nombre)}"></iframe><p class="visor-nota"><a href="${esc(src(a))}" target="_blank" rel="noopener">Abrir el PDF en otra pestaña</a></p>`
      : a.tipo === 'video'
        ? `<video src="${esc(src(a))}" controls playsinline></video>`
        : `<img src="${esc(src(a))}" alt="${esc(a.nombre)}">`;
    modal({ titulo: a.nombre, ancho: 'ancho', cuerpo: () => `<div class="visor">${media}</div>` });
  };

  const LIMITE = { foto: 40, video: 50, pdf: 25 }; // las fotos se achican antes de subir; 50 MB es el máximo de Supabase en el plan gratuito
  const tipoDe = f => (f.type.startsWith('image/') ? 'foto' : f.type.startsWith('video/') ? 'video' : f.type === 'application/pdf' ? 'pdf' : '');
  /* Lo elegido se ve antes de subirlo. El marco punteado y el renglón de arriba lo distinguen de lo que ya quedó guardado */
  const vistaPrevia = a => (a.tipo === 'pdf' ? `<span class="adj-doc">${icono('archivo')}PDF</span>`
    : a.tipo === 'video' ? `<video src="${esc(a.url)}#t=0.1" muted playsinline preload="metadata"></video>` : `<img src="${esc(a.url)}" alt="" decoding="async">`);
  const listaArchivos = clave => {
    const lista = App.archivos[clave] || [];
    return lista.length ? `<p class="ayuda">${U.plural(lista.length, 'archivo elegido', 'archivos elegidos')}, todavía sin subir.</p><ul class="adjuntos">${lista.map((a, i) => `<li><span class="adj-v">${vistaPrevia(a)}</span>
        <span class="adj-n" title="${esc(a.nombre)}">${esc(a.nombre)}</span><small>${NOMBRE_TIPO[a.tipo]} · ${U.tamano(a.tamano)}</small>
        <button type="button" class="btn-link" data-accion="quitarArchivo" data-clave="${clave}" data-i="${i}" aria-label="Quitar ${esc(a.nombre)}">Quitar</button></li>`).join('')}</ul>` : '';
  };
  /* Selector de archivos todavía sin enviar. soloMedia: sin PDF */
  const selector = (clave, o = {}) => `<div class="selector">
      <div class="selector-b">
        <label class="btn">${icono('camara')}Sacar foto<input class="oculto" type="file" accept="image/*" capture="environment" data-archivos="${clave}"></label>
        ${o.soloFoto ? `<label class="btn">${icono('clip')}Elegir foto<input class="oculto" type="file" accept="image/*" data-archivos="${clave}" data-media="1" data-foto="1"></label>`
    : `<label class="btn">${icono('clip')}${o.soloMedia ? 'Elegir fotos o videos' : 'Fotos, videos o PDF'}<input class="oculto" type="file" accept="image/*,video/*${o.soloMedia ? '' : ',application/pdf'}" multiple data-archivos="${clave}" ${o.soloMedia ? 'data-media="1"' : ''}></label>`}
      </div>
      <div class="pendientes" id="arch-${clave}">${listaArchivos(clave)}</div>
      <p class="error" id="arch-e-${clave}" role="alert"></p>
    </div>`;
  const pintarArchivos = clave => { const el = document.getElementById('arch-' + clave); if (el) el.innerHTML = listaArchivos(clave); };
  const recibirArchivos = input => {
    const clave = input.dataset.archivos, lista = App.archivos[clave] || (App.archivos[clave] = []), fallas = [];
    [...input.files].forEach(f => {
      const tipo = tipoDe(f);
      if (!tipo || (tipo === 'pdf' && input.dataset.media) || (tipo !== 'foto' && input.dataset.foto)) fallas.push(`"${f.name}" no es un formato admitido${input.dataset.foto ? ': subí una foto' : ''}.`);
      else if (!f.size) fallas.push(`"${f.name}" está vacío.`);
      else if (f.size > LIMITE[tipo] * 1048576) fallas.push(`"${f.name}" pesa ${U.tamano(f.size)}; el máximo es ${LIMITE[tipo]} MB.`);
      else lista.push({ nombre: f.name, tipo, tamano: f.size, archivo: f, url: URL.createObjectURL(f) });
    });
    input.value = '';
    pintarArchivos(clave);
    const e = document.getElementById('arch-e-' + clave), aviso = input.form && $('[data-error]', input.form);
    if (e) e.textContent = fallas.join(' ');
    if (aviso) aviso.textContent = ''; // el "falta la foto" ya no corresponde: al enviar se vuelve a revisar todo
  };
  App.acciones.quitarArchivo = el => { App.archivos[el.dataset.clave].splice(Number(el.dataset.i), 1); pintarArchivos(el.dataset.clave); };

  /* ---------- Renglones de insumos ---------- */
  const UNIDADES = ['unidad', 'litro', 'kg', 'rollo', 'caja'];
  const renglonNuevo = () => ({ descripcion: '', cantidad: 1, unidad: 'unidad' });
  const filas = clave => (App.renglones[clave] || (App.renglones[clave] = [renglonNuevo()]));
  const filasHTML = clave => filas(clave).map((r, i) => `<div class="renglon">
      <label class="campo r-desc"><span>Insumo ${i + 1}</span><input value="${esc(r.descripcion)}" data-renglon="${clave}" data-i="${i}" data-k="descripcion" placeholder="Ej.: Tinta DTF blanca 1 L"></label>
      <label class="campo r-cant"><span>Cantidad</span><input type="number" min="1" step="1" inputmode="numeric" value="${esc(r.cantidad)}" data-renglon="${clave}" data-i="${i}" data-k="cantidad"></label>
      <label class="campo r-uni"><span>Unidad</span><select data-renglon="${clave}" data-i="${i}" data-k="unidad">${UNIDADES.map(u => `<option${u === r.unidad ? ' selected' : ''}>${u}</option>`).join('')}</select></label>
      <button type="button" class="btn r-x" data-accion="quitarRenglon" data-clave="${clave}" data-i="${i}" aria-label="Quitar renglón ${i + 1}"${filas(clave).length === 1 ? ' disabled' : ''}>${icono('no')}</button>
    </div>`).join('');
  const renglones = clave => `<fieldset class="renglones"><legend>Insumos del pedido</legend><div id="reng-${clave}">${filasHTML(clave)}</div>
      <button type="button" class="btn" data-accion="sumarRenglon" data-clave="${clave}">${icono('mas')}Agregar renglón</button></fieldset>`;
  const pintarRenglones = clave => { const el = document.getElementById('reng-' + clave); if (el) el.innerHTML = filasHTML(clave); };
  App.acciones.sumarRenglon = el => { const k = el.dataset.clave; filas(k).push(renglonNuevo()); pintarRenglones(k); const inputs = $$(`[data-renglon="${k}"][data-k="descripcion"]`); inputs[inputs.length - 1].focus(); };
  App.acciones.quitarRenglon = el => { filas(el.dataset.clave).splice(Number(el.dataset.i), 1); pintarRenglones(el.dataset.clave); };
  const anotarRenglon = el => { const r = filas(el.dataset.renglon)[Number(el.dataset.i)]; if (r) r[el.dataset.k] = el.value; };

  /* ---------- Conversación ---------- */
  const hilo = (mensajes, o = {}) => `<ol class="hilo" tabindex="0" aria-label="${esc(o.nombre || 'Conversación')}">${mensajes.length ? mensajes.map(m => `<li class="${o.propio && m.rol === o.propio ? 'propio' : ''}"><p class="msg-h"><b>${esc(m.autor)}</b> <span>${esc(m.rol)}</span> <time>${U.fechaHora(m.fecha)}</time>${m.via === 'whatsapp' ? ` <span class="via-wa">${icono('whatsapp')}por WhatsApp</span>` : ''}${m.fueraDeHorario ? ' <span class="via-fh">fuera de horario</span>' : ''}</p><p class="msg-t">${esc(m.texto)}</p></li>`).join('') : `<li class="nada">${esc(o.vacio || 'Todavía no hay mensajes.')}</li>`}</ol>`;

  /* ---------- Formularios ---------- */
  const opciones = (nombre, lista, valor, o = {}) => `<fieldset class="opciones${o.grande ? ' grande' : ''}"><legend>${esc(o.leyenda || nombre)}</legend>${lista.map(([v, t, ayuda, tono, foto]) => `<label class="${tono ? 'op-' + tono : ''}${foto ? ' op-foto' : ''}"><input type="radio" name="${nombre}" value="${esc(v)}"${v === valor ? ' checked' : ''}${o.borrador ? ` data-borrador="${o.borrador}"` : ''}${o.cambio ? ` data-cambio="${o.cambio}"` : ''}><span>${foto || ''}<span><b>${esc(t)}</b>${ayuda ? `<small>${esc(ayuda)}</small>` : ''}</span></span></label>`).join('')}</fieldset>`;
  /* Casillas (varias opciones): cada una guarda su borrador por separado */
  const casillas = (nombre, lista, o = {}) => `<fieldset class="opciones casillas"><legend>${esc(o.leyenda || nombre)}</legend>${lista.map(([v, t]) => `<label><input type="checkbox" name="${nombre}" value="${esc(v)}"${(o.marcadas || []).includes(v) ? ' checked' : ''}${o.borrador ? ` data-borrador="${o.borrador}:${esc(v)}"` : ''}><span><span><b>${esc(t)}</b></span></span></label>`).join('')}</fieldset>`;
  const select = (lista, valor) => lista.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(valor) ? ' selected' : ''}>${esc(t)}</option>`).join('');
  const datos = form => Object.fromEntries(new FormData(form).entries());
  /* Si la pantalla se redibujó mientras se esperaba, el formulario es otro: se busca el que está a la vista */
  const fallo = (form, msg) => {
    let f = form;
    if (f && !f.isConnected && f.dataset) f = document.querySelector(`form[data-form="${f.dataset.form}"]${f.dataset.caso ? `[data-caso="${f.dataset.caso}"]` : ''}`) || dlg();
    const e = f && $('[data-error]', f);
    if (!e) { if (msg) toast(msg); return; } 
    e.textContent = msg; e.scrollIntoView({ block: 'nearest' });
  };
  const limpiar = prefijo => {
    ['borradores', 'archivos', 'renglones'].forEach(g => Object.keys(App[g]).forEach(k => { if (k === prefijo || k.startsWith(prefijo + ':') || k.startsWith(prefijo + '_')) delete App[g][k]; }));
  };
  /* Vuelve a poner lo que se estaba escribiendo después de repintar */
  const restaurar = raiz => $$('[data-borrador]', raiz).forEach(el => {
    const v = App.borradores[el.dataset.borrador];
    if (v === undefined) return;
    if (el.type === 'radio') el.checked = el.value === v; else if (el.type === 'checkbox') el.checked = v; else el.value = v;
  });

  /* ---------- Modal ---------- */
  let actual = null;
  const dlg = () => document.getElementById('modal');
  const pintarModal = () => {
    const d = dlg();
    d.className = actual.ancho || '';
    d.innerHTML = `<div class="m-h"><h2 id="m-t">${esc(actual.titulo)}</h2><button type="button" class="btn-ico" data-accion="cerrarModal" aria-label="Cerrar">${icono('no')}</button></div><div class="m-c">${actual.cuerpo()}</div>`;
    restaurar(d);
  };
  function modal(o) {
    actual = o;
    pintarModal();
    if (!dlg().open) dlg().showModal();
    const f = $('[autofocus]', dlg()) || $('.m-c input, .m-c select, .m-c textarea', dlg());
    if (f) f.focus();
  }
  const refrescarModal = () => { if (actual && dlg().open) pintarModal(); };
  const cerrarModal = () => { if (dlg().open) dlg().close(); actual = null; };
  App.acciones.cerrarModal = cerrarModal;

  function toast(texto, o = {}) {
    const t = document.createElement('div');
    t.className = 'toast' + (o.tono ? ' t-' + o.tono : '');
    t.innerHTML = `<p>${esc(texto)}</p>${o.href ? `<a href="${o.href}">${esc(o.enlace || 'Ver')}</a>` : ''}`;
    const zona = document.getElementById('toasts');
    zona.appendChild(t);
    while (zona.children.length > 3) zona.firstElementChild.remove();
    /* En la capa superior para que no quede debajo de un modal abierto */
    try { if (zona.matches(':popover-open')) zona.hidePopover(); zona.showPopover(); } catch { /* sin soporte: queda en el flujo normal */ }
    setTimeout(() => t.remove(), o.ms || 4500);
  }

  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); toast('Copiado: ' + texto); } catch { toast('No se pudo copiar. Seleccionalo y copialo a mano.'); }
  }
  App.acciones.copiar = el => copiar(el.dataset.texto);

  /* Espera una acción pedida desde un formulario: muestra el error o limpia el borrador y avisa. o.alTerminar recibe el resultado */
  const resolver = async (form, pedido, o = {}) => {
    const r = await pedido;
    if (r && r.error) { fallo(form, r.error); return false; }
    if (o.limpiar) limpiar(o.limpiar);
    if (o.cerrar) cerrarModal();
    const texto = typeof o.toast === 'function' ? o.toast(r || {}) : o.toast;
    if (texto) toast(texto, o.toastOpc);
    App.pintar();
    return true;
  };

  return { $, $$, icono, chip, estado, prioridad, mono, kv, vacio, pasos, adjuntos, src, selector, renglones, filas, anotarRenglon, recibirArchivos, hilo, opciones, casillas, select, datos, fallo, limpiar, restaurar, modal, refrescarModal, cerrarModal, toast, resolver };
})();
