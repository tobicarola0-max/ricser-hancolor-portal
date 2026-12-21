/* Informes básicos. Una "falla" es un caso de repuesto o garantía, contado por su fecha de carga. */
import { U } from '../util.js';
import { Store } from '../almacen.js';
import { App, UI } from '../ui.js';

(() => {
  const { esc } = U;
  const S = Store;
  let periodo = '365';
  const PERIODOS = [['90', 'Últimos 90 días'], ['365', 'Últimos 12 meses'], ['0', 'Todo']];

  const contar = (lista, clave) => {
    const m = new Map();
    lista.forEach(x => { const k = clave(x) || 'Sin dato'; m.set(k, (m.get(k) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const barras = (datos, total) => {
    if (!datos.length) return UI.vacio('No hay fallas en el período.');
    const max = datos[0][1];
    return `<ul class="barras">${datos.map(([k, n]) => `<li tabindex="0" data-tip="${esc(k)}: ${U.plural(n, 'falla', 'fallas')} (${Math.round(n / total * 100)}% del período)"><span class="b-n">${esc(k)}</span><span class="b-p"><i style="width:${n / max * 100}%"></i></span><b class="mono">${n}</b></li>`).join('')}</ul>`;
  };
  function porMes(fallas, desde) {
    const ultimo = U.mesActual(), primero = desde ? U.iso(desde).slice(0, 7) : fallas.reduce((m, c) => (c.creado.slice(0, 7) < m ? c.creado.slice(0, 7) : m), ultimo);
    const meses = [];
    for (let k = primero; k <= ultimo; k = U.sumarMeses(k, 1)) meses.push({ k, rotulo: `${U.MESES[Number(k.slice(5)) - 1]} ${k.slice(2, 4)}`, n: fallas.filter(c => c.creado.startsWith(k)).length });
    const ult = meses.slice(-15), max = Math.max(1, ...ult.map(m => m.n));
    return `<ol class="columnas">${ult.map(m => `<li tabindex="0" data-tip="${m.rotulo}: ${U.plural(m.n, 'falla', 'fallas')}"><b class="mono">${m.n || ''}</b><i style="height:${m.n / max * 100}%"></i><span>${m.rotulo}</span></li>`).join('')}</ol>`;
  }
  function cruce(fallas) {
    const lotes = [...new Set(S.db.equipos.map(e => e.lote).filter(Boolean))].sort();
    const piezas = contar(fallas, c => c.pieza).map(x => x[0]);
    if (!piezas.length) return UI.vacio('No hay fallas en el período.');
    const n = (p, l) => fallas.filter(c => c.pieza === p && S.equipo(c.equipoId).lote === l).length;
    const max = Math.max(1, ...piezas.flatMap(p => lotes.map(l => n(p, l))));
    return `<div class="tabla-w"><table class="tabla cruce"><thead><tr><th scope="col">Pieza</th>${lotes.map(l => `<th scope="col" class="mono">${esc(l)}<small>${U.plural(S.db.equipos.filter(e => e.lote === l).length, 'equipo', 'equipos')}</small></th>`).join('')}</tr></thead>
      <tbody>${piezas.map(p => `<tr><th scope="row">${esc(p)}</th>${lotes.map(l => { const v = n(p, l); return `<td class="mono" style="--v:${v / max}">${v || '<span class="tenue">0</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  App.informesHTML = () => {
    const desde = periodo === '0' ? null : new Date(Date.now() - Number(periodo) * 864e5);
    const enPeriodo = f => !desde || U.aFecha(f) >= desde;
    const creados = S.db.casos.filter(c => enPeriodo(c.creado));
    const fallas = creados.filter(c => c.tipo === 'repuesto');
    const cerrados = S.db.casos.filter(c => c.cerrado && enPeriodo(c.cerrado));
    const abiertos = S.db.casos.filter(S.abierto);
    const promedio = l => (l.length ? l.reduce((s, c) => s + U.diasEntre(c.creado, c.cerrado), 0) / l.length : null);
    const dias = v => (v == null ? '—' : `${U.num(v)} días`);
    const dato = (n, t) => `<div class="dato"><b class="mono">${n}</b><span>${t}</span></div>`;
    const sec = App.seccionHTML;
    return App.cabeceraPagina('Fallas', 'Fallas recurrentes por pieza, modelo y lote. Los informes de gestión son del Administrador General.', `<div class="seg" role="group" aria-label="Período">${PERIODOS.map(([v, t]) => `<button type="button" data-accion="periodo" data-v="${v}" aria-pressed="${periodo === v}">${t}</button>`).join('')}</div>`) +
      `<div class="datos">${dato(abiertos.length, 'casos abiertos hoy')}${dato(creados.length, 'casos cargados en el período')}${dato(promedio(cerrados) == null ? '—' : U.num(promedio(cerrados)), 'días promedio de resolución')}${dato(S.db.equipos.filter(e => e.operacion === 'detenido').length, 'equipos detenidos hoy')}</div>
      <div class="dos">${sec('Fallas por pieza', barras(contar(fallas, c => c.pieza), fallas.length))}${sec('Fallas por modelo', barras(contar(fallas, c => S.equipo(c.equipoId).modelo), fallas.length))}</div>
      <div class="dos">${sec('Fallas por lote', barras(contar(fallas, c => S.equipo(c.equipoId).lote), fallas.length))}${sec('Fallas por mes', porMes(fallas, desde))}</div>` +
      sec('Dónde se repiten: pieza por lote', cruce(fallas)) +
      sec('Casos y resolución por tipo', App.tablaHTML(['Tipo', 'Abiertos hoy', 'Cerrados en el período', 'Tiempo promedio de resolución'], Object.entries(S.TIPOS).map(([k, t]) => {
        const cs = cerrados.filter(c => c.tipo === k);
        return { celdas: [`<b>${t.nombre}</b>`, `<span class="mono">${abiertos.filter(c => c.tipo === k).length}</span>`, `<span class="mono">${cs.length}</span>`, dias(promedio(cs))] };
      })));
  };
  App.acciones.periodo = el => { periodo = el.dataset.v; App.pintar(); };
})();
