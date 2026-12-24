/* Espacio HanColor. Solo recibe lo que entregan las vistas factory_* de la base: no hay ningún cliente, contacto, dirección,
   precio ni nota interna, ni en la pantalla ni en lo que viaja por la red. Por eso acá no existen Store.caso ni Store.cliente. */
import { U } from '../util.js';
import { Store } from '../almacen.js';
import { App, UI } from '../ui.js';
import { Recorrido } from '../recorrido.js';

(() => {
  const { esc, fecha, fechaHora } = U;
  const S = Store;
  const { icono, chip, kv, vacio } = UI;
  const yo = () => App.actor();
  const BASE = '/fabrica';
  /* [clave, nombre, filtro, qué hacer] */
  const GRUPOS = [
    ['responder', 'Por responder', v => v.estado === 'fabrica', 'Aprobá o rechazá la garantía'],
    ['despachar', 'Por despachar', v => v.estado === 'aprobado', 'Cargá la guía aérea'],
    ['camino', 'En camino', v => v.estado === 'despachado', 'Ricser confirma la llegada'],
    ['cerrados', 'Finalizados', v => ['rechazado', 'recibido', 'cerrado'].includes(v.estado), 'Historial de respuestas'],
  ];
  const FRASES = ['Aprobado: enviamos pieza nueva.', 'Aprobado: enviamos la pieza y un repuesto extra.', 'No cubre: daño por uso o falta de limpieza.', 'No cubre: la pieza fue manipulada.'];
  const ACCION = { fabrica: 'Responder', aprobado: 'Cargar guía', despachado: 'Ver envío' };
  let grupo = '', q = '';

  const grupoDe = v => GRUPOS.find(g => g[2](v))[0];
  const desdeDe = v => (v.estado === 'aprobado' ? v.respondido : v.estado === 'despachado' && v.envio ? v.envio.despachado : v.derivado);
  const espera = v => { const h = (Date.now() - U.aFecha(desdeDe(v))) / 36e5; return { texto: U.hace(desdeDe(v)), tarde: (v.estado === 'fabrica' && h > 48) || (v.estado === 'aprobado' && h > 72) }; };
  /* Primero el que espera hace más; los finalizados, del más nuevo al más viejo */
  const ordenar = (l, g) => l.slice().sort((a, b) => (g === 'cerrados' ? b.derivado.localeCompare(a.derivado) : desdeDe(a).localeCompare(desdeDe(b))));

  const tarjeta = v => {
    const e = espera(v), activo = ['fabrica', 'aprobado', 'despachado'].includes(v.estado);
    return `<li><a class="fab-card${e.tarde && activo ? ' tarde' : ''}" href="${BASE}/caso/${v.numero}">
      ${App.miniatura(v.foto, 'fab-foto')}
      <span class="fab-t"><span class="mono caso-n">${v.numero}</span><b>${esc(v.pieza)}</b><span>${esc(v.modelo)} · serie <span class="mono">${esc(v.serie)}</span> · lote <span class="mono">${esc(v.lote)}</span></span>
        <span class="chips">${chip(v.estadoTexto, v.tono)}${activo ? `<span class="espera${e.tarde ? ' tarde' : ''}">${icono('reloj')}${esc(e.texto)}</span>` : ''}<span class="tenue">${icono('camara')}${U.plural(v.adjuntos.length, 'archivo', 'archivos')}</span></span></span>
      <span class="btn${v.estado === 'fabrica' || v.estado === 'aprobado' ? ' btn-p' : ''}">${ACCION[v.estado] || 'Ver'}</span></a></li>`;
  };

  function lista() {
    const todos = S.listaFabrica(), t = U.clave(q);
    const activo = grupo || (todos.some(GRUPOS[0][2]) ? 'responder' : todos.some(GRUPOS[1][2]) ? 'despachar' : todos.some(GRUPOS[2][2]) ? 'camino' : 'responder');
    const l = t ? todos.filter(v => [v.numero, v.modelo, v.serie, v.lote, v.pieza, v.envio && v.envio.guia].some(x => x && U.clave(x).includes(t))) : todos.filter(GRUPOS.find(g => g[0] === activo)[2]);
    return `<div class="centro fab">
      <header class="pagina-h"><div><h1>Casos de garantía</h1><p>Reclamos que Ricser le envió a HanColor. Empezá por el que espera hace más. Las horas son de Argentina.</p>${porDespachar() ? `<p><a class="btn btn-p" href="${BASE}/pedidos">Pedidos de repuestos por despachar <span class="mono">${porDespachar()}</span></a></p>` : `<p><a class="btn-link" href="${BASE}/pedidos">Pedidos de repuestos</a></p>`}</div>
        <label class="campo"><span>Buscar</span><input type="search" id="q-fab" value="${esc(q)}" data-entrada="qFab" placeholder="Caso, serie, lote o pieza"></label></header>
      <div class="fab-tabs" role="group" aria-label="Casos por etapa">${GRUPOS.map(([k, n, f, ayuda]) => { const cant = todos.filter(f).length; return `<button type="button" class="fab-tab${k === 'responder' && cant ? ' urgente' : ''}" data-accion="grupoFabrica" data-v="${k}" aria-pressed="${!t && activo === k}"><b class="mono">${cant}</b><span>${n}</span><small>${ayuda}</small></button>`; }).join('')}</div>
      <div id="res-fab">${l.length ? `<ul class="fab-lista">${ordenar(l, t ? '' : activo).map(tarjeta).join('')}</ul>` : vacio(t ? 'No hay casos con esa búsqueda.' : 'No hay casos en esta lista.')}</div>
      <p class="alerta t-info">${icono('candado')}<span>Este portal muestra solo datos técnicos del equipo y la evidencia del reclamo.</span></p></div>`;
  }
  App.acciones.grupoFabrica = el => { grupo = el.dataset.v; q = ''; App.pintar(); };
  App.entradas.qFab = el => { q = el.value; App.pintar(); };

  /* ---------- Panel de acción: un solo paso claro por etapa ---------- */
  function accion(v) {
    const id = v.numero;
    if (v.estado === 'fabrica') return `<section class="bloque fab-accion-b"><div class="bloque-h"><h2>Tu respuesta</h2></div>
      <form data-form="respuestaFab" data-caso="${id}" class="apilado">
        <fieldset class="decision"><legend>1 · ¿Cubre la garantía?</legend>
          <label class="dec-si"><input type="radio" name="res" value="aprobada" data-borrador="fab:${id}:res"><span>${icono('ok')}<b>Sí, aprobar</b><small>Se envía la pieza</small></span></label>
          <label class="dec-no"><input type="radio" name="res" value="rechazada" data-borrador="fab:${id}:res"><span>${icono('no')}<b>No, rechazar</b><small>No corresponde garantía</small></span></label>
        </fieldset>
        <label class="campo"><span>2 · Respuesta técnica</span><textarea name="texto" rows="4" data-borrador="fab:${id}:r" placeholder="Diagnóstico, condición de la aprobación o motivo del rechazo"></textarea></label>
        <div class="frases" role="group" aria-label="Frases rápidas">${FRASES.map(f => `<button type="button" class="ficha" data-accion="frase" data-texto="${esc(f)}">${esc(f)}</button>`).join('')}</div>
        <p class="error" data-error role="alert"></p>
        <button class="btn btn-p btn-block">3 · Enviar respuesta</button>
      </form>
      <p class="ayuda">¿Falta información? <a href="#mensaje-fab" data-accion="pedirInfo">Pedísela a Ricser</a> sin responder todavía.</p></section>`;
    if (v.estado === 'aprobado') return `<section class="bloque fab-accion-b"><div class="bloque-h"><h2>Cargá el despacho</h2></div>
      <form data-form="despachoFab" data-caso="${id}" class="apilado">
        <p class="ayuda">Ricser recibe un mail con la guía y sigue el envío.</p>
        <label class="campo"><span>Guía aérea (AWB)</span><input name="guia" class="mono" data-borrador="fab:${id}:g" placeholder="AWB 000-0000 0000"></label>
        <label class="campo"><span>Transportista</span><input name="transportista" data-borrador="fab:${id}:t" placeholder="Ej.: courier aéreo"></label>
        <label class="campo"><span>Llegada estimada</span><input type="date" name="eta" data-borrador="fab:${id}:e"></label>
        <p class="error" data-error role="alert"></p><button class="btn btn-p btn-block">Informar despacho</button></form>
      ${v.respuesta ? `<blockquote>${esc(v.respuesta)}<small>Aprobada · ${fechaHora(v.respondido)}</small></blockquote>` : ''}</section>`;
    const texto = { rechazado: 'Rechazaste este reclamo. Si Ricser manda más información, te llega por mail.', despachado: 'Despachado. Ricser confirma cuando la pieza llegue.', recibido: 'Ricser confirmó que la pieza llegó.', cerrado: 'Caso finalizado.' }[v.estado];
    return `<section class="bloque fab-accion-b"><div class="bloque-h"><h2>Estado</h2></div><p>${esc(texto)}</p>
      ${v.respuesta ? `<blockquote>${esc(v.respuesta)}<small>${v.resolucion === 'aprobada' ? 'Aprobada' : 'Rechazada'} · ${fechaHora(v.respondido)}</small></blockquote>` : ''}
      ${v.envio ? kv([['Guía aérea', `<span class="mono">${esc(v.envio.guia)}</span>`], ['Transportista', esc(v.envio.transportista)], ['Despachado', fechaHora(v.envio.despachado)], ['Llegada estimada', v.envio.eta && fecha(v.envio.eta)], ['Recibido por Ricser', v.envio.recibido && fechaHora(v.envio.recibido)]]) : ''}</section>`;
  }

  function detalle(numero) {
    const todos = S.listaFabrica(), v = todos.find(x => x.numero === numero);
    if (!v) return `<div class="centro">${vacio('Ese caso no existe o no es un reclamo de garantía enviado a HanColor.', `<a class="btn" href="${BASE}">Ver casos de garantía</a>`)}</div>`;
    const g = grupoDe(v), mismos = ordenar(todos.filter(x => grupoDe(x) === g), g), i = mismos.findIndex(x => x.numero === v.numero), sig = mismos[i + 1];
    const pasos = ['Recibido', v.resolucion === 'rechazada' ? 'Rechazado' : 'Respondido', 'Despachado', 'Recibido por Ricser'];
    const actual = { fabrica: 0, aprobado: 1, rechazado: 1, despachado: 2, recibido: 3, cerrado: 3 }[v.estado];
    const reco = S.recorridoFabrica(v);
    return `<div class="centro fab">
      <nav class="fab-nav"><a class="volver" href="${BASE}">${icono('volver')}Casos de garantía</a>${mismos.length > 1 ? `<span class="tenue">${i + 1} de ${mismos.length} · ${GRUPOS.find(x => x[0] === g)[1].toLowerCase()}</span>` : ''}${sig ? `<a class="btn btn-sm" href="${BASE}/caso/${sig.numero}">Siguiente ${icono('ir')}</a>` : ''}</nav>
      <header class="fab-h">${App.miniatura(v.foto, 'fab-foto grande')}<div><p class="mono caso-n">${v.numero}</p><h1>${esc(v.pieza)}</h1><p>${esc(v.modelo)} · serie <span class="mono">${esc(v.serie)}</span> · lote <span class="mono">${esc(v.lote)}</span></p></div>${chip(v.estadoTexto, v.tono)}</header>
      ${UI.pasos(pasos, actual, v.estado === 'rechazado')}
      <div class="fab-grid">
        <div class="fab-main">
          ${App.seccionHTML('Lo que reporta Ricser', `${kv([['Pieza reportada', esc(v.pieza)], ['Recibido', fechaHora(v.derivado)], ['Esperando', ['fabrica', 'aprobado'].includes(v.estado) ? esc(espera(v).texto) : '—']])}<p class="descripcion">${esc(v.descripcion)}</p>`)}
          ${App.seccionHTML(`Evidencia (${v.adjuntos.length})`, UI.adjuntos(v.adjuntos, { sinAutor: true, vacio: 'Ricser no adjuntó fotos ni videos.' }))}
          ${reco && v.estado !== 'aprobado' ? Recorrido.panel(reco) : ''}
          ${App.seccionHTML('Mensajes con Ricser', `${UI.hilo(v.mensajes, { propio: 'Fábrica' })}<form data-form="mensajeFab" data-caso="${v.numero}" class="redactar"><label class="campo"><span>Nuevo mensaje</span><textarea id="mensaje-fab" name="texto" rows="2" data-borrador="fab:${v.numero}:m"></textarea></label><div class="redactar-f"><small>Ricser lo ve en el caso.</small><button class="btn btn-p">Enviar</button></div><p class="error" data-error role="alert"></p></form>`)}
        </div>
        <aside class="fab-accion">${accion(v)}</aside>
      </div></div>`;
  }
  /* Una frase rápida completa la respuesta y marca la decisión */
  App.acciones.frase = el => {
    const f = el.closest('form'), t = f.elements.texto;
    t.value = t.value.trim() ? `${t.value.trim()} ${el.dataset.texto}` : el.dataset.texto;
    t.dispatchEvent(new Event('input', { bubbles: true }));
    const res = el.dataset.texto.startsWith('Aprobado') ? 'aprobada' : 'rechazada', r = f.querySelector(`input[name="res"][value="${res}"]`);
    r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true }));
    t.focus();
  };
  App.acciones.pedirInfo = (el, e) => { e.preventDefault(); const t = document.getElementById('mensaje-fab'); if (!t.value.trim()) { t.value = 'Necesitamos más información para evaluar: '; t.dispatchEvent(new Event('input', { bubbles: true })); } t.scrollIntoView({ block: 'center' }); t.focus(); };
  App.formularios.respuestaFab = f => {
    const d = UI.datos(f), id = f.dataset.caso;
    if (!d.res) return UI.fallo(f, 'Elegí si aprobás o rechazás la garantía.');
    return UI.resolver(f, S.responderFabrica(id, d.res, d.texto, yo()), { limpiar: `fab:${id}`, toast: d.res === 'aprobada' ? 'Garantía aprobada' : 'Garantía rechazada' });
  };
  App.formularios.despachoFab = f => { const id = f.dataset.caso; return UI.resolver(f, S.despachar(id, UI.datos(f), yo()), { limpiar: 'fab:' + id, toast: 'Despacho informado a Ricser' }); };
  App.formularios.mensajeFab = f => { const id = f.dataset.caso; return UI.resolver(f, S.mensaje(id, 'fabrica', UI.datos(f).texto, yo()), { limpiar: `fab:${id}:m`, toast: 'Mensaje enviado' }); };

  /* ---------- Pedidos de repuestos: lo que Ricser le compra a HanColor (pieza, modelos y cantidad; nada del cliente ni precios) ---------- */
  const pedidosFab = () => S.db.pedidos || [];
  const porDespachar = () => pedidosFab().filter(p => p.estado === 'pedido').length;
  const ESTADO_PEDIDO = { pedido: ['Por despachar', 'aviso'], despachado: ['En camino', 'info'], recibido: ['Recibido por Ricser', 'ok'] };
  const ORDEN_PEDIDO = { pedido: 0, despachado: 1, recibido: 2 };
  function pedidos() {
    const l = pedidosFab().slice().sort((a, b) => ORDEN_PEDIDO[a.estado] - ORDEN_PEDIDO[b.estado] || b.pedido.localeCompare(a.pedido)), hoy = U.iso(new Date()).slice(0, 10);
    return `<div class="centro fab"><a class="volver" href="${BASE}">${icono('volver')}Casos de garantía</a>
      <header class="pagina-h"><div><h1>Pedidos de repuestos</h1><p>Repuestos que Ricser le compra a HanColor. Cargá la guía cuando los despachás.</p></div></header>
      ${l.length ? `<ul class="lista pedidos-fab">${l.map(p => `<li><div class="apilado"><p class="pedido-t"><b>${esc(p.pieza)} × ${p.cantidad}</b>${chip(...ESTADO_PEDIDO[p.estado])}</p><small>${p.modelos.length ? p.modelos.map(esc).join(', ') : 'Todos los modelos'} · pedido ${U.hace(p.pedido)}</small>
        ${p.guia ? `<small>Guía <span class="mono">${esc(p.guia)}</span>${p.transportista ? ` · ${esc(p.transportista)}` : ''}${p.eta ? ` · llega aprox. ${U.dia(p.eta)}` : ''}</small>` : ''}
        ${p.estado === 'pedido' ? `<form data-form="despachoPedido" data-id="${p.id}" class="en-fila"><label class="campo"><span>Guía</span><input name="guia" data-borrador="fp:${p.id}:g" autocomplete="off"></label><label class="campo"><span>Transportista</span><input name="transportista" data-borrador="fp:${p.id}:t"></label><label class="campo"><span>Llega aprox.</span><input type="date" name="eta" min="${hoy}"></label><button class="btn btn-p">Despachado</button><p class="error" data-error role="alert"></p></form>` : ''}</div></li>`).join('')}</ul>` : vacio('Ricser todavía no te pidió repuestos.')}
      <p class="alerta t-info">${icono('candado')}<span>Acá solo ves la pieza, los modelos y la cantidad: ni el cliente ni los precios.</span></p></div>`;
  }
  App.formularios.despachoPedido = f => UI.resolver(f, S.despacharPedido(f.dataset.id, UI.datos(f), yo()), { limpiar: 'fp:' + f.dataset.id, toast: 'Despacho informado a Ricser' });

  App.vistas.fabrica = ruta => {
    if (ruta.seccion === 'pedidos') return pedidos();
    if (ruta.seccion === 'avisos') return `<div class="centro">${App.mailsHTML(S.db.comunicaciones.filter(w => w.canal === 'mail' && w.para === 'fabrica'), 'Mails de Ricser', 'Lo que Ricser te mandó por mail: casos nuevos, recordatorios y novedades.')}</div>`;
    return ruta.seccion === 'caso' && ruta.id ? detalle(ruta.id) : lista();
  };
})();
