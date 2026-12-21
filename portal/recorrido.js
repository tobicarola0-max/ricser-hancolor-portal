/* Dibujo del seguimiento: recorrido con avión, camión o técnico. Recibe un objeto ya filtrado por las reglas
   (recorridoCliente, recorridoInterno o recorridoFabrica); acá no se leen datos.
   r.pos es dónde va el vehículo, contado en etapas: 1.5 es la mitad del tramo entre la segunda y la tercera. */
import { U } from './util.js';
import { Catalogo } from './catalogo.js';

export const Recorrido = (() => {
  const { esc } = U;
  const FORMAS = {
    avion: '<path d="M22 12c0 .9-1 1.4-2 1.4h-5.2L10.6 21H8.6l2-7.6H6l-1.7 2.2H2.6L3.600 12 2.600 8.400h1.7L6 10.600h4.600L8.600 3h2l4.200 7.600H20c1 0 2 .5 2 1.400z"/>',
    camion: '<path d="M2 6h11.500v10H2zM14.500 9h3.700L22 12.800V16h-7.500z"/><circle cx="6.500" cy="17" r="2.200"/><circle cx="17.500" cy="17" r="2.200"/>',
    tecnico: '<path d="M21 6.500a5.500 5.500 0 0 1-7.600 5.100L6.500 18.500a2.100 2.100 0 0 1-3-3l6.900-6.900A5.500 5.500 0 0 1 17.500 1.600L14.300 4.800l.7 3.200 3.200.7 3.2-3.200c-.2.300-.4.6-.4 1z"/>',
    remoto: '<path d="M3 4h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-7v2h3v2H7v-2h3v-2H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm1 2v9h16V6z"/>',
  };
  FORMAS.taller = FORMAS.tecnico;
  const NOMBRE_MEDIO = { avion: 'Avión', camion: 'Camión', tecnico: 'Técnico', remoto: 'Conexión remota', taller: 'Taller' };
  const icono = medio => `<svg class="veh-i" viewBox="0 0 24 24" aria-hidden="true">${FORMAS[medio]}</svg>`;

  /* ---------- Geometría (unidades del viewBox; sin tramo aéreo se recorta el espacio de arriba) ---------- */
  const X0 = 66, X1 = 1134, BAJO = 168, ALTO = 58;
  function geometria(r) {
    const n = r.pasos.length, x = r.pasos.map((_, i) => X0 + (X1 - X0) * (n < 2 ? 0 : i / (n - 1)));
    const k = r.arco ? r.pasos.findIndex(p => p.nombre === 'En camino') : -1;
    const hayArco = k > 0 && k < n - 1;
    const y = x.map((_, i) => (hayArco && i === k ? ALTO : BAJO));
    let d = `M${X0} ${BAJO}`;
    if (hayArco) {
      const a = x[k] - x[k - 1], b = x[k + 1] - x[k];
      d += ` L${x[k - 1]} ${BAJO} C${x[k - 1] + a * 0.5} ${BAJO} ${x[k] - a * 0.45} ${ALTO} ${x[k]} ${ALTO} C${x[k] + b * 0.45} ${ALTO} ${x[k + 1] - b * 0.5} ${BAJO} ${x[k + 1]} ${BAJO}`;
    }
    d += ` L${X1} ${BAJO}`;
    const p = posicion(r), i = Math.min(n - 1, Math.floor(p)), f = p - i;
    const destino = i >= n - 1 ? x[n - 1] : x[i] + f * (x[i + 1] - x[i]);
    return { n, x, y, d, destino, hayArco, k };
  }
  const posicion = r => (r.terminado ? r.pasos.length - 1 : Math.max(0, Math.min(r.pasos.length - 1, r.pos != null ? r.pos : r.actual)));
  const viaja = r => !r.terminado && posicion(r) % 1 !== 0;
  const porcentaje = r => Math.round(posicion(r) / Math.max(1, r.pasos.length - 1) * 100);

  function mapa(r) {
    const g = geometria(r);
    const nodos = r.pasos.map((p, i) => {
      const est = i < r.actual || r.terminado ? 'hecho' : i === r.actual ? (r.malo ? 'malo' : 'actual') : '';
      const arriba = g.hayArco && i === g.k;
      const ancla = i === 0 ? 'start' : i === g.n - 1 ? 'end' : 'middle';
      const tx = i === 0 ? g.x[i] - 14 : i === g.n - 1 ? g.x[i] + 14 : g.x[i];
      return `<g class="nodo ${est}"><circle cx="${g.x[i]}" cy="${g.y[i]}" r="7"/>
        <text x="${tx}" y="${arriba ? 20 : BAJO + 44}" text-anchor="${ancla}" class="n-nombre">${esc(p.nombre)}</text>
        ${arriba ? '' : `<text x="${tx}" y="${BAJO + 63}" text-anchor="${ancla}" class="n-lugar">${esc(p.lugar)}</text>`}</g>`;
    }).join('');
    return `<svg class="mapa${r.terminado ? ' fin' : ''}${r.malo ? ' malo' : ''}" viewBox="${g.hayArco ? '0 0 1200 236' : '0 134 1200 102'}" data-recorrido="${esc(r.numero + ':' + r.estadoTexto)}" data-x="${g.destino}" data-inicio="${g.x[0]}" data-rota="${r.medio === 'avion' ? 1 : ''}" role="img" aria-label="${esc(`${r.numero}: ${r.donde}. Etapa ${r.actual + 1} de ${g.n}`)}">
      <path class="r-base" d="${g.d}"/><path class="r-brillo" d="${g.d}"/><path class="r-hecho" d="${g.d}"/><path class="r-flujo" d="${g.d}"/>
      ${nodos}
      <g class="vehiculo${viaja(r) ? ' viaja' : ''}" transform="translate(${g.destino} ${BAJO})"><circle r="25"/><g class="v-giro"><g transform="translate(-15 -15) scale(1.25)">${FORMAS[r.medio]}</g></g></g>
    </svg>`;
  }

  const vertical = r => `<ol class="recorrido-v">${r.pasos.map((p, i) => {
    const est = i < r.actual || r.terminado ? 'hecho' : i === r.actual ? (r.malo ? 'malo' : 'actual') : '';
    const aca = i === r.actual && !r.terminado;
    return `<li class="${est}"${aca ? ' aria-current="step"' : ''}><span class="rv-n">${aca || (r.terminado && i === r.pasos.length - 1) ? icono(r.medio) : ''}</span><span><b>${esc(p.nombre)}</b><small>${esc(p.lugar)}</small></span></li>`;
  }).join('')}</ol>`;

  const foto = e => (e && e.foto ? `<img class="cp-foto" src="${Catalogo.porId[e.foto].thumb}" alt="">` : '');

  /* Panel completo: dónde está, el recorrido y los datos del envío */
  const panel = (r, o = {}) => `<article class="cockpit${r.publico ? ' publico' : ''}">
      <header class="cp-h">${foto(r.equipo)}<div><b class="mono">${esc(r.numero)}</b><span>${esc(r.titulo)}${r.equipo ? ' · ' + esc(r.equipo.modelo) : ''}</span></div><span class="chip t-${r.tono}">${esc(r.estadoTexto)}</span></header>
      <p class="cp-donde${r.malo ? ' malo' : ''}">${icono(r.medio)}<span><small>Dónde está</small><b>${esc(r.donde)}</b></span></p>
      ${mapa(r)}${vertical(r)}
      ${r.nota ? `<p class="cp-nota">${esc(r.nota)}</p>` : ''}
      <dl class="cp-datos">${r.datos.concat([['Etapa', `${r.actual + 1} de ${r.pasos.length}`]]).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v || '—')}</dd></div>`).join('')}</dl>
      ${o.href ? `<a class="cp-link" href="${o.href}">${esc(o.enlace || 'Ver el pedido')}</a>` : ''}
    </article>`;

  /* Riel chico para las listas */
  const riel = r => {
    const p = porcentaje(r), ult = r.pasos.length - 1;
    return `<span class="riel${r.malo ? ' malo' : ''}" role="img" aria-label="${esc(`${NOMBRE_MEDIO[r.medio]}: ${r.donde}`)}">
      <span class="riel-via"><i style="width:${p}%"></i><span class="riel-veh" style="left:${p}%">${icono(r.medio)}</span></span>
      <span class="riel-r"><span>${esc(r.pasos[0].nombre)}</span><span>${esc(r.pasos[ult].nombre)}</span></span></span>`;
  };

  /* ---------- Movimiento: el vehículo sale del inicio la primera vez que se muestra ---------- */
  const vistos = new Set();
  const largoEnX = (path, total, x) => { let a = 0, b = total; for (let i = 0; i < 28; i++) { const m = (a + b) / 2; if (path.getPointAtLength(m).x < x) a = m; else b = m; } return (a + b) / 2; };
  function ubicar(svg, largo, total) {
    const path = svg.querySelector('.r-hecho'), veh = svg.querySelector('.vehiculo'), p = path.getPointAtLength(largo);
    let giro = 0;
    if (svg.dataset.rota) {
      const q = path.getPointAtLength(Math.min(total, largo + 3)), r = path.getPointAtLength(Math.max(0, largo - 3));
      giro = Math.atan2(q.y - r.y, q.x - r.x) * 180 / Math.PI;
    }
    veh.setAttribute('transform', `translate(${p.x} ${p.y})`);
    veh.querySelector('.v-giro').setAttribute('transform', `rotate(${giro})`);
    path.style.strokeDasharray = svg.querySelector('.r-brillo').style.strokeDasharray = `${largo} ${total + 10}`;
  }
  function activar(raiz) {
    const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    raiz.querySelectorAll('svg[data-recorrido]').forEach(svg => {
      if (!svg.getClientRects().length) return; // en celular se muestra la versión vertical
      const path = svg.querySelector('.r-hecho'), total = path.getTotalLength();
      const fin = largoEnX(path, total, Number(svg.dataset.x)), clave = svg.dataset.recorrido;
      if (quieto || vistos.has(clave)) { ubicar(svg, fin, total); return; }
      vistos.add(clave);
      const t0 = performance.now(), dura = 1600;
      const paso = t => {
        if (!svg.isConnected) return;
        const k = Math.min(1, Math.max(0, (t - t0) / dura)), s = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        ubicar(svg, fin * s, total);
        if (k < 1) requestAnimationFrame(paso);
      };
      ubicar(svg, 0, total);
      requestAnimationFrame(paso);
      /* Si la pestaña está oculta no hay cuadros: se deja igual en su lugar */
      setTimeout(() => { if (svg.isConnected) ubicar(svg, fin, total); }, dura + 200);
    });
  }

  return { panel, riel, mapa, activar, icono, porcentaje };
})();
