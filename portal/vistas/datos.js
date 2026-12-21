/* Datos y Claude, en Coordinación. Dos niveles para ordenar los datos:
   1. Revisión automática: reglas fijas del Store (nombres repetidos, datos que faltan). Gratis y siempre disponible.
   2. Claude: lee los casos y los equipos y encuentra lo que una regla no ve. La clave de la API vive en el servidor
      (app/api/claude/route.ts). Lo que se envía no tiene clientes, contactos, direcciones ni precios, y los códigos (C01, E01)
      se traducen acá, en el navegador. Claude sugiere y Coordinación decide: nada cambia solo. */
import { U } from '../util.js';
import { Store } from '../almacen.js';
import { App, UI } from '../ui.js';

(() => {
  const { esc } = U;
  const S = Store;
  const { icono, chip } = UI;
  const yo = () => App.actor();
  const BASE = '/coordinacion';
  const cl = { estado: '', tarea: '', error: '', resultado: null, hechos: new Set() };

  const TIPO = { 'nombre-distinto': 'Nombre distinto', 'falta-dato': 'Falta un dato', contradiccion: 'No coincide', 'posible-duplicado': 'Posible duplicado', clasificacion: 'Clasificación', patron: 'Patrón de falla' };
  const IMP = { alta: ['Alta', 'peligro'], media: ['Media', 'aviso'], baja: ['Baja', 'neutro'] };
  const TAREAS = {
    datos: ['Revisar los datos', 'Contradicciones, duplicados y nombres distintos para lo mismo'],
    fallas: ['Buscar patrones en las fallas', 'Qué se repite por modelo y lote, y qué preguntarle a HanColor'],
  };
  const ESTADO = {
    consultando: ['Comprobando…', 'neutro'], listo: ['Conectado', 'ok'], 'sin-servidor': ['Sin conexión', 'aviso'], 'sin-clave': ['Falta la clave', 'aviso'],
  };
  const AYUDA = {
    'sin-servidor': 'No se pudo consultar al servidor. Recargá la página y probá de nuevo.',
    'sin-clave': 'Falta cargar la clave de la API en Vercel (ANTHROPIC_API_KEY) y volver a publicar. Los pasos están en el README, en "Claude".',
  };

  async function conectar() {
    cl.estado = 'consultando';
    const j = await S.pedir('/api/claude');
    cl.estado = j.estado || 'sin-servidor';
    App.pintar();
  }

  /* ---------- Hallazgos: los automáticos y los de Claude se ven igual ---------- */
  const fila = (h, clave, pie, acciones) => `<li class="hallazgo imp-${h.importancia}"><span class="h-i">${chip(...IMP[h.importancia])}</span>
      <div><p class="h-t"><b>${esc(h.titulo)}</b> <small>${esc(TIPO[h.tipo] || h.tipo)}</small></p><p>${esc(h.detalle)}</p>${h.sugerencia ? `<p class="h-s"><b>Qué hacer:</b> ${esc(h.sugerencia)}</p>` : ''}${pie}</div>
      <span class="acciones">${acciones}<button type="button" class="btn-link" data-accion="hallazgoListo" data-clave="${esc(clave)}">Listo</button></span></li>`;
  const automaticos = () => S.revisionDatos().filter(x => !cl.hechos.has(x.id));
  const accionAuto = a => (a.href ? `<a class="btn btn-sm" href="${a.href}">${esc(a.texto)}</a>` : `<button type="button" class="btn btn-sm btn-p" data-accion="${a.accion}" data-pieza="${esc(a.datos.pieza)}" data-nueva="${esc(a.datos.nueva)}">${esc(a.texto)}</button>`);
  App.acciones.hallazgoListo = el => { cl.hechos.add(el.dataset.clave); App.pintar(); };
  App.acciones.unificarPieza = async el => { const r = await S.unificarPieza(el.dataset.pieza, el.dataset.nueva, yo()); UI.toast(r.error || `${U.plural(r.casos, 'caso pasó', 'casos pasaron')} a "${el.dataset.nueva}"`, { tono: r.error ? '' : 'ok' }); };

  /* ---------- Claude ---------- */
  function resultadoHTML(r) {
    const visibles = r.hallazgos.map((h, i) => [h, `claude:${r.fecha}:${i}`]).filter(([, k]) => !cl.hechos.has(k));
    const enlaces = h => {
      const casos = h.casos.filter(n => S.caso(n)).map(n => `<a class="mono" href="${BASE}/casos/${n}">${n}</a>`);
      const equipos = h.equipos.map(k => S.equipo(r.codigos[k])).filter(Boolean).map(e => `<a href="${BASE}/equipos/${e.id}">${esc(e.modelo)} (${esc(S.cliente(e.clienteId).nombre)})</a>`);
      return casos.length + equipos.length ? `<p class="h-l">${casos.concat(equipos).join(' · ')}</p>` : '';
    };
    return `<div class="resultado" aria-live="polite">
      <div class="bloque-h"><h3>${esc(TAREAS[r.tarea][0])} · ${U.hora(r.fecha)}</h3><button type="button" class="btn-link" data-accion="claudeCerrar">Cerrar</button></div>
      <p class="descripcion">${esc(r.resumen)}</p>
      ${visibles.length ? `<ul class="hallazgos">${visibles.map(([h, k]) => fila(h, k, enlaces(h), '')).join('')}</ul>` : `<p class="alerta t-ok">${icono('ok')}<span>No quedan sugerencias por revisar.</span></p>`}
      ${r.uso ? `<p class="ayuda">Costó aproximadamente USD ${r.uso.costo.toLocaleString('es-AR', { maximumFractionDigits: 2, minimumFractionDigits: 2 })} (${U.num(r.uso.entrada + r.uso.salida)} tokens).</p>` : ''}</div>`;
  }
  function claudeHTML() {
    const casos = S.paraClaude().envio.casos.length, listo = cl.estado === 'listo';
    const botones = Object.entries(TAREAS).map(([k, [t, d]]) => `<button type="button" class="tarea" data-accion="claudePedir" data-tarea="${k}"${cl.tarea ? ' disabled' : ''}>${icono(k === 'datos' ? 'lista' : 'grafico')}<span><b>${t}</b><small>${d}</small></span></button>`).join('');
    return `<p class="ayuda">Claude lee ${casos} casos de los últimos seis meses y todos los equipos, sin clientes, contactos, direcciones ni precios. Vos decidís qué corregir: nada cambia solo.</p>
      ${AYUDA[cl.estado] ? `<p class="alerta t-info">${icono('brillo')}<span>${AYUDA[cl.estado]}</span></p>` : ''}
      ${listo ? `<div class="tareas">${botones}</div>` : ''}
      ${cl.tarea ? `<p class="cargando" role="status"><span></span>Claude está leyendo los datos. Puede tardar un minuto.</p>` : ''}
      ${cl.error ? `<p class="error" role="alert">${esc(cl.error)}</p>` : ''}
      <div class="acciones izq"><button type="button" class="btn btn-sm" data-accion="claudeEnvio">${icono('candado')}Ver qué se envía</button></div>
      ${cl.resultado ? resultadoHTML(cl.resultado) : ''}`;
  }
  App.datosHTML = () => {
    if (!cl.estado) conectar();
    const auto = automaticos();
    return App.cabeceraPagina('Datos y Claude', 'Ordená los datos para que los informes y los avisos salgan bien.') +
      App.seccionHTML('Revisión automática', auto.length ? `<ul class="hallazgos">${auto.map(x => fila(Object.assign({ sugerencia: '' }, x), x.id, '', x.acciones.map(accionAuto).join(''))).join('')}</ul>` : `<p class="alerta t-ok">${icono('ok')}<span>Los datos están en orden.</span></p>`, `<span class="cuenta-h mono">${auto.length}</span>`) +
      App.seccionHTML('Claude', `<div class="apilado">${claudeHTML()}</div>`, chip(...(ESTADO[cl.estado] || ESTADO.consultando)));
  };

  App.acciones.claudePedir = async el => {
    const tarea = el.dataset.tarea, env = S.paraClaude();
    if (cl.tarea) return;
    if (env.control.some(x => !x.ok)) { cl.error = 'No se envió nada: el control encontró datos de un cliente. Miralo en "Ver qué se envía".'; App.pintar(); return; }
    Object.assign(cl, { tarea, error: '', resultado: null });
    App.pintar();
    const j = await S.pedir('/api/claude', { tarea, datos: env.envio });
    if (j.error) cl.error = j.error; else { cl.resultado = Object.assign({ tarea, fecha: U.iso(new Date()), codigos: env.codigos }, j); S.sincronizar(); }
    cl.tarea = '';
    App.pintar();
  };
  App.acciones.claudeCerrar = () => { cl.resultado = null; App.pintar(); };
  App.acciones.claudeEnvio = () => {
    const env = S.paraClaude();
    UI.modal({ titulo: 'Qué se le envía a Claude', ancho: 'ancho', cuerpo: () => `
      <ul class="control">${env.control.map(x => `<li class="${x.ok ? 'ok' : 'mal'}">${icono(x.ok ? 'ok' : 'no')}<span>${x.nombre}: <b>${x.ok ? 'no van' : 'aparecen: ' + esc(x.valores.slice(0, 5).join(', '))}</b></span></li>`).join('')}</ul>
      <p class="ayuda">Son ${env.envio.casos.length} casos y ${env.envio.equipos.length} equipos, con códigos en lugar de nombres. Solo tu navegador sabe que C01 es un cliente en particular. Tampoco van notas internas, mensajes ni guías. Así se ven algunos:</p>
      <pre class="msg-previa">${esc(env.envio.casos.slice(-3).concat(env.envio.equipos.slice(0, 1)).map(x => JSON.stringify(x, null, 1)).join('\n'))}</pre>` });
  };
})();
