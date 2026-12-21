/* Espacio del Administrador General: informes de gestión, supervisión y cuentas.
   Los números los calcula la base en el momento (función informe_gestion) y solo se los entrega a este rol.
   Definiciones (a validar con Ricser):
   - Efectividad de un técnico: servicios (visitas y remotos) resueltos en la primera intervención.
   - Efectividad de Coordinación y general: casos cerrados completos dentro del plazo objetivo de cada tipo.
   - Respuesta de Coordinación: horas de atención (lun a vie, 9 a 18) desde que entra un pedido por el portal hasta la primera acción. */
import { U } from '../util.js';
import { Store } from '../almacen.js';
import { App, UI } from '../ui.js';

(() => {
  const { esc } = U;
  const S = Store;
  const { icono, chip, vacio } = UI;
  const BASE = '/admin';
  const PESTANAS = [['tecnicos', 'Desempeño por técnico'], ['coordinadores', 'Estructura por coordinador'], ['coordinacion', 'Desempeño de coordinación'], ['cierre', 'Cierre de mes']];
  let mesElegido = '';

  /* ---------- Períodos ---------- */
  const anterior = mes => U.sumarMeses(mes, -1);
  const meses = () => Array.from({ length: 12 }, (_, i) => U.sumarMeses(U.mesActual(), -i));
  const nombreMes = mes => { const [y, m] = mes.split('-').map(Number); return `${U.MESES_LARGO[m - 1]} ${y}`; };
  const enCurso = mes => mes === U.mesActual();
  /* El cierre es del último mes completo; el mes en curso se puede mirar igual */
  const mes = () => mesElegido || anterior(U.mesActual());

  /* ---------- Presentación ---------- */
  const fmt = { pct: v => (v == null ? '—' : `${v} %`), horas: v => U.horasTexto(v), dias: v => (v == null ? '—' : `${U.num(Math.round(v * 10) / 10)} días`), n: v => (v == null ? '—' : U.num(v)) };
  /* Compara con el mes anterior. mejor: 'sube' | 'baja' | null (sin juicio). Redondea como se muestra,
     para que la diferencia coincida con los dos valores que se leen. */
  const redondear = (v, tipo) => (v == null ? null : tipo === 'horas' ? Math.round(v * 60) / 60 : tipo === 'dias' ? Math.round(v * 10) / 10 : Math.round(v));
  function delta(actual0, previo0, tipo, mejor) {
    const actual = redondear(actual0, tipo), previo = redondear(previo0, tipo);
    if (actual == null || previo == null) return { clase: 'neutro', texto: 'Sin dato para comparar', bien: null, valor: '' };
    const dif = actual - previo, abs = Math.abs(dif), s = dif > 0 ? '+' : '−';
    if (abs < 1e-6) return { clase: 'neutro', texto: 'Sin cambios', bien: null, valor: '' };
    const valor = s + (tipo === 'pct' ? `${abs} pts` : tipo === 'horas' ? U.horasTexto(abs) : tipo === 'dias' ? `${U.num(Math.round(abs * 10) / 10)} días` : U.num(abs));
    const rel = previo && tipo !== 'pct' ? `${s}${Math.round(abs / previo * 100)} %` : '';
    const detalle = rel ? `${valor}, ${rel}` : valor;
    if (!mejor) return { clase: 'neutro', texto: detalle, bien: null, valor: detalle };
    const bien = mejor === 'sube' ? dif > 0 : dif < 0;
    return { clase: bien ? 'ok' : 'peligro', texto: `${bien ? 'Mejoró' : 'Empeoró'} ${valor}${rel ? ` (${rel})` : ''}`, bien, valor: detalle };
  }
  const flecha = d => (d.bien === null ? '' : (d.valor.startsWith('+') ? '↑' : '↓'));
  const deltaHTML = (actual, previo, tipo, mejor) => { const d = delta(actual, previo, tipo, mejor); return `<span class="delta t-${d.clase}">${flecha(d)} ${esc(d.texto)}</span>`; };
  const barra = v => (v == null ? '' : `<span class="barra-mini" aria-hidden="true"><i style="width:${Math.max(2, Math.min(100, v))}%"></i></span>`);

  function selectorMes() {
    return `<label class="campo en-linea"><span>Mes</span><select data-cambio="mesAdmin">${UI.select(meses().map(m => [m, `${nombreMes(m)}${enCurso(m) ? ' (en curso)' : ''}`]), mes())}</select></label>`;
  }
  const marcoInformes = (activa, cuerpo) => `${App.cabeceraPagina('Informes de gestión', `${nombreMes(mes())} comparado con ${nombreMes(anterior(mes()))}${enCurso(mes()) ? '. Mes en curso: los volúmenes son parciales.' : '.'}`, selectorMes())}
    <p class="alerta t-info">${icono('candado')}<span>Solo el Administrador General ve estos informes.</span></p>
    <nav class="pestanas" aria-label="Informes">${PESTANAS.map(([k, t]) => `<a href="${BASE}/${k}"${k === activa ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
    ${cuerpo}`;
  App.cambios.mesAdmin = el => { mesElegido = el.value; App.pintar(); };

  function vistaTecnicos(r) {
    /* También figura quien ya no está, si trabajó en esos meses */
    const filas = S.db.usuarios.filter(u => u.rol === 'Técnico' && r.tecnicos[u.id]).map(t => ({ t, a: r.tecnicos[t.id].a, b: r.tecnicos[t.id].b })).filter(x => x.t.activo || x.a.servicios || x.b.servicios).sort((x, y) => (y.a.efectividad || 0) - (x.a.efectividad || 0));
    return App.seccionHTML('Servicios realizados y efectividad', App.tablaHTML(['Técnico', 'Coordina', 'Servicios realizados', 'Efectividad', 'Contra el mes anterior', 'Días hasta resolver', 'Horas de taller', 'Abiertos hoy'], filas.map(({ t, a, b }) => ({ celdas: [
      `<b>${esc(t.nombre)}</b>${t.zona ? `<small>${esc(t.zona)}</small>` : ''}`, esc(S.nombreTecnico(t.coordinadorId)), `<span class="mono">${a.servicios}</span><small>${b.servicios} el mes anterior</small>`,
      `<span class="medidor"><b class="mono">${fmt.pct(a.efectividad)}</b>${barra(a.efectividad)}</span>`, deltaHTML(a.efectividad, b.efectividad, 'pct', 'sube'), `<span class="mono">${fmt.dias(a.dias)}</span>`, `<span class="mono">${a.horas ? `${U.num(a.horas)} h` : '—'}</span>`, `<span class="mono">${a.abiertos}</span>`] }))) +
      '<p class="ayuda">Servicios: visitas, soportes remotos y reparaciones de taller. Efectividad: visitas y remotos resueltos en la primera intervención, según lo que marca Coordinación al cerrar.</p>');
  }

  function vistaCoordinadores(r) {
    return `<div class="coords">${S.coordinadores().map(u => {
      const { a } = r.coordinadores[u.id], cartera = S.db.clientes.filter(c => c.coordinadorId === u.id), techs = S.tecnicosDe(u.id);
      const dato = (n, t) => `<div class="dato"><b class="mono">${n}</b><span>${t}</span></div>`;
      return `<section class="bloque coord"><div class="bloque-h"><h2>${esc(u.nombre)}</h2><small>${U.plural(cartera.length, 'cliente', 'clientes')} · ${cartera.filter(c => c.clasificacion === 'prioridad').length} prioridad · ${U.plural(techs.length, 'técnico', 'técnicos')}</small></div>
        <div class="datos d3">${dato(a.creados, 'casos ingresados')}${dato(a.cerrados, 'cerrados')}${dato(a.abiertos, 'abiertos hoy')}${dato(a.garantias, 'garantías en curso')}${dato(a.visitas, 'visitas realizadas')}${dato(fmt.pct(a.efectividad), 'dentro de plazo')}</div>
        <h3>Técnicos a cargo</h3>
        ${App.tablaHTML(['Técnico', 'Zona', 'Servicios', 'Efectividad', 'Abiertos hoy'], techs.map(t => { const x = r.tecnicos[t.id].a; return { celdas: [`<b>${esc(t.nombre)}</b>`, esc(t.zona) || '—', `<span class="mono">${x.servicios}</span>`, `<span class="mono">${fmt.pct(x.efectividad)}</span>`, `<span class="mono">${x.abiertos}</span>`] }; }), { apilar: false })}
        <h3>Casos por tipo</h3>
        ${App.tablaHTML(['Tipo', 'Ingresados', 'Cerrados'], a.porTipo.map(([k, i, c]) => ({ celdas: [esc(S.TIPOS[k].nombre), `<span class="mono">${i}</span>`, `<span class="mono">${c}</span>`] })), { apilar: false })}
        <h3>Cartera</h3><p class="cartera">${cartera.map(c => `<span class="cartera-c">${App.estrella(c.id)}${esc(c.nombre)}</span>`).join('')}</p></section>`;
    }).join('')}</div>`;
  }

  function vistaCoordinacion(r) {
    const filas = S.coordinadores().map(u => ({ u, a: r.coordinadores[u.id].a, b: r.coordinadores[u.id].b }));
    return App.seccionHTML('Tiempo de respuesta y efectividad', App.tablaHTML(['Coordinador', 'Primera respuesta promedio', 'Contra el mes anterior', 'Respondidos en menos de 2 h', 'Efectividad (dentro de plazo)', 'Contra el mes anterior', 'Casos cerrados', 'Sin primera respuesta hoy'], filas.map(({ u, a, b }) => ({ celdas: [
      `<b>${esc(u.nombre)}</b>`, `<b class="mono">${fmt.horas(a.respuesta)}</b><small>${fmt.horas(b.respuesta)} el mes anterior</small>`, deltaHTML(a.respuesta, b.respuesta, 'horas', 'baja'),
      `<span class="mono">${fmt.pct(a.rapidas)}</span>`, `<span class="medidor"><b class="mono">${fmt.pct(a.efectividad)}</b>${barra(a.efectividad)}</span>`, deltaHTML(a.efectividad, b.efectividad, 'pct', 'sube'),
      `<span class="mono">${a.cerrados}</span>`, `<span class="mono">${a.sinRespuesta}</span>`] }))) +
      `<p class="ayuda">Respuesta: horas de atención (lunes a viernes de 9 a 18) desde que entra un pedido por el portal hasta la primera acción de Coordinación. Lo cargado por teléfono no cuenta: se atiende en la llamada. Plazos objetivo: remoto ${S.PLAZOS.remoto} días, visita ${S.PLAZOS.visita} (${S.PLAZOS.visitaAlta} si el equipo está detenido), repuesto ${S.PLAZOS.repuesto}, insumos ${S.PLAZOS.insumos}. En el taller cuenta la primera fecha prometida.</p>`);
  }

  const KPIS = [
    ['efectividad', 'Efectividad general', 'pct', 'sube', 'Casos cerrados completos dentro del plazo objetivo'],
    ['primeraVez', 'Resolución en la primera intervención', 'pct', 'sube', 'Visitas y remotos sin necesitar otra intervención'],
    ['respuesta', 'Respuesta de Coordinación', 'horas', 'baja', 'Promedio en horas de atención'],
    ['resolucion', 'Tiempo de resolución', 'dias', 'baja', 'Del alta al cierre, en días corridos'],
    ['rechazo', 'Garantías rechazadas por HanColor', 'pct', 'baja', 'Sobre las respondidas en el mes'],
    ['recurrentes', 'Fallas a reevaluar', 'n', 'baja', 'Piezas que se repiten en un mismo modelo'],
    ['cerrados', 'Casos cerrados', 'n', null, 'Volumen del mes'],
  ];
  function vistaCierre(r) {
    const m = mes(), pm = anterior(m), { a, b } = r.global, lista = r.fallas;
    const fmtDe = t => fmt[t];
    const comparados = KPIS.filter(k => k[3]).map(([k, nombre, tipo, mejor]) => ({ nombre, tipo, d: delta(a[k], b[k], tipo, mejor), a: a[k], b: b[k] }));
    const mejoras = comparados.filter(x => x.d.bien === true), peores = comparados.filter(x => x.d.bien === false);
    const frase = x => `<li><b>${esc(x.nombre)}:</b> pasó de ${fmtDe(x.tipo)(x.b)} a ${fmtDe(x.tipo)(x.a)} (${esc(x.d.valor)}).</li>`;
    return `<h2 class="sub">Cierre de ${nombreMes(m)}</h2>
      <div class="kpis">${KPIS.map(([k, nombre, tipo, mejor, ayuda]) => `<div class="kpi"><span class="kpi-t">${esc(nombre)}</span><b class="mono">${fmt[tipo](a[k])}</b>${deltaHTML(a[k], b[k], tipo, mejor)}<small>${esc(ayuda)} · ${nombreMes(pm)}: ${fmt[tipo](b[k])}</small></div>`).join('')}</div>
      <div class="dos">
        ${App.seccionHTML('Mejoras respecto al mes anterior', mejoras.length ? `<ul class="mejoras ok">${mejoras.map(frase).join('')}</ul>` : '<p class="nada">No hubo mejoras en los indicadores.</p>')}
        ${App.seccionHTML('A revisar', peores.length ? `<ul class="mejoras mal">${peores.map(frase).join('')}</ul>` : '<p class="nada">Ningún indicador empeoró.</p>')}
      </div>
      ${App.seccionHTML('Fallas a reevaluar', lista.length ? App.tablaHTML(['Pieza y modelo', 'Lotes', 'Este mes', 'Mes anterior', 'Por qué'], lista.map(x => ({ celdas: [`<b>${esc(x.pieza)}</b><small>${esc(x.modelo)}</small>`, x.lotes.map(l => `<span class="mono">${esc(l)}</span>`).join(' · '), `<b class="mono">${x.n}</b>`, `<span class="mono">${x.np}</span>`, `<span class="chips">${x.etiquetas.map(t => chip(t, t.startsWith('Crítica') ? 'peligro' : 'aviso')).join('')}</span>`] })))
        + '<p class="ayuda">Recurrente: la misma pieza falló 3 o más veces en el mismo modelo. Crítica: al menos una vez con el equipo detenido. Sirve para hablar con HanColor por lote.</p>' : vacio('No hay fallas recurrentes ni críticas en el mes.'))}`;
  }

  const CALCULAR = { tecnicos: vistaTecnicos, coordinadores: vistaCoordinadores, coordinacion: vistaCoordinacion, cierre: vistaCierre };
  App.informesAdmin = seccion => {
    const activa = CALCULAR[seccion] ? seccion : 'cierre', { datos, error } = S.informe(mes());
    return marcoInformes(activa, datos ? CALCULAR[activa](datos) : error ? vacio(error) : '<p class="cargando" role="status"><span></span>Calculando sobre los casos…</p>');
  };
})();
