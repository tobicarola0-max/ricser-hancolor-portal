/* Espacio Técnicos: pensado para el celular en campo. Ve la parte técnica de la ficha; nunca costos ni cobros. */
import { U } from '../util.js';
import { Store } from '../almacen.js';
import { App, UI } from '../ui.js';

(() => {
  const { esc, fecha, fechaHora, hora, dia } = U;
  const S = Store;
  const { icono, chip, prioridad, estado, kv, vacio } = UI;
  const yo = () => App.actor();
  const BASE = '/tecnicos';
  let filtro = 'pendientes';
  let formPieza = '';

  const misCasos = () => S.db.casos.filter(c => c.tecnicoId === App.estado.tecnico && (c.tipo === 'visita' || c.tipo === 'remoto'));
  const pendiente = c => ['asignada', 'en_sitio', 'agendado'].includes(c.estado);
  /* Los equipos que tiene en el banco del taller, primero los que hay que entregar antes */
  const enTaller = () => S.db.casos.filter(c => c.tipo === 'taller' && c.tecnicoId === App.estado.tecnico && S.EN_BANCO.includes(c.estado))
    .sort((a, b) => (a.taller.prometido || '9999').localeCompare(b.taller.prometido || '9999'));
  const bloque = (titulo, cuerpo, abierto) => `<details class="plegable"${abierto ? ' open' : ''} data-d="${titulo}"><summary>${titulo}</summary><div>${cuerpo}</div></details>`;

  const fila = c => {
    const e = c.equipoId ? S.equipo(c.equipoId) : null;
    return `<li><a href="${BASE}/visita/${c.numero}" class="visita p-${c.prioridad}">
      <span class="v-cuando">${App.miniatura(e)}<b>${c.turno ? dia(c.turno) : 'Sin fecha'}</b><span class="mono">${c.turno ? hora(c.turno) : ''}</span></span>
      <span class="v-que"><b>${esc(S.cliente(c.clienteId).nombre)}</b><span>${esc(e ? e.modelo : '')}</span><small>${esc(e ? `${e.direccion}, ${e.localidad}` : '')}</small>
        <span class="chips">${c.tipo === 'visita' ? chip(S.ESTADO_EQUIPO[c.estadoEquipo].nombre, c.prioridad === 'alta' ? 'peligro' : c.prioridad === 'media' ? 'aviso' : 'neutro') : chip(c.subtipo, 'info')}${estado(c)}</span></span>
      ${icono('ir')}</a></li>`;
  };

  const filaTaller = c => {
    const e = S.equipo(c.equipoId), t = c.taller;
    return `<li><a href="${BASE}/taller/${c.numero}" class="visita p-${c.prioridad}">
      <span class="v-cuando">${App.miniatura(e)}<b>${t.prometido ? dia(t.prometido) : 'Sin fecha'}</b><span>${t.prometido ? 'entrega' : ''}</span></span>
      <span class="v-que"><b>${esc(e ? e.modelo : '')}</b><span>${esc(S.cliente(c.clienteId).nombre)}</span><small>${esc(t.ubicacion)}</small>
        <span class="chips">${estado(c)}</span></span>
      ${icono('ir')}</a></li>`;
  };

  function lista() {
    const t = S.usuario(App.estado.tecnico), todos = misCasos();
    const visitas = todos.filter(c => c.tipo === 'visita');
    const verPend = filtro === 'pendientes';
    const mostrar = visitas.filter(c => pendiente(c) === verPend).sort(verPend ? S.porUrgencia : (a, b) => b.creado.localeCompare(a.creado));
    const remotos = todos.filter(c => c.tipo === 'remoto' && pendiente(c)).sort((a, b) => a.turno.localeCompare(b.turno)), taller = enTaller();
    return `<div class="angosto"><header class="pagina-h"><div><h1>Mis visitas</h1><p>${esc(t.nombre)}${t.zona ? ` · ${esc(t.zona)}` : ''}</p></div></header>
      <div class="seg ancho-total" role="group" aria-label="Filtrar visitas">${[['pendientes', `Pendientes (${visitas.filter(pendiente).length})`], ['hechas', 'Realizadas']].map(([v, n]) => `<button type="button" data-accion="filtroTec" data-v="${v}" aria-pressed="${filtro === v}">${n}</button>`).join('')}</div>
      ${verPend ? '<p class="ayuda">Ordenadas por urgencia y fecha.</p>' : ''}
      ${mostrar.length ? `<ul class="visitas">${mostrar.map(fila).join('')}</ul>` : vacio(verPend ? 'No tenés visitas pendientes. Cuando Coordinación te asigne una, aparece acá.' : 'Todavía no hay visitas realizadas.')}
      ${verPend && remotos.length ? `<h2 class="sub">Soportes remotos a tu cargo</h2><ul class="visitas">${remotos.map(fila).join('')}</ul>` : ''}
      ${verPend && taller.length ? `<h2 class="sub">Equipos en el taller a tu cargo</h2><ul class="visitas">${taller.map(filaTaller).join('')}</ul>` : ''}</div>`;
  }
  App.acciones.filtroTec = el => { filtro = el.dataset.v; App.pintar(); };

  function detalle(numero) {
    const c = S.caso(numero);
    if (!c || c.tecnicoId !== App.estado.tecnico) return `<div class="angosto">${vacio('Esa visita no está asignada a vos.', `<a class="btn" href="${BASE}">Volver a mis visitas</a>`)}</div>`;
    const e = S.equipo(c.equipoId), p = S.contacto(e.contactoId || c.contactoId), cl = S.cliente(c.clienteId);
    const mapa = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${e.direccion}, ${e.localidad}, Argentina`);
    const pedidas = S.db.casos.filter(x => x.origenId === c.id);
    const enCurso = c.tipo === 'visita' && ['asignada', 'en_sitio'].includes(c.estado);
    return `<div class="angosto con-barra"><a class="volver" href="${BASE}">${icono('volver')}Mis visitas</a>
      ${App.miniatura(e, 'vitrina-foto')}
      <header class="campo-h"><p class="chips">${prioridad(c.prioridad)}${estado(c)}</p><h1>${esc(cl.nombre)}</h1><p>${esc(e.modelo)} · <span class="mono">${c.numero}</span></p><p class="cuando">${icono('reloj')}${c.turno ? `${dia(c.turno)}, ${hora(c.turno)}` : 'Sin fecha'}</p></header>
      <div class="accesos">
        <a class="acceso" href="${mapa}" target="_blank" rel="noopener">${icono('mapa')}<span><b>${esc(e.direccion)}</b><small>${esc(e.localidad)} · abrir mapa</small></span></a>
        <a class="acceso" href="tel:${U.digitos(p.telefono)}">${icono('telefono')}<span><b>${esc(p.nombre)}</b><small>${esc(p.puesto)} · ${esc(p.telefono)}</small></span></a>
      </div>
      <section class="bloque"><div class="bloque-h"><h2>Qué pasa</h2></div><p class="descripcion">${esc(c.descripcion) || esc(c.subtipo)}</p>${c.adjuntos.length ? UI.adjuntos(c.adjuntos) : ''}</section>
      ${bloque('Datos previos de instalación', kv([['Estado del lugar', esc(e.pre.estadoLugar)], ['Requisitos eléctricos', esc(e.pre.electrico)], ['Espacio', esc(e.pre.espacio)], ['Observaciones', esc(e.pre.observaciones)]]), true)}
      ${fichaEquipo(c, e)}
      ${c.mensajes.some(m => m.canal === 'interno') ? bloque('Notas internas de Ricser', UI.hilo(c.mensajes.filter(m => m.canal === 'interno')), true) : ''}
      ${c.observaciones.length ? `<section class="bloque"><div class="bloque-h"><h2>Lo que ya cargaste</h2></div><ul class="lista">${c.observaciones.map(o => `<li><div><b>${esc(o.quien)} · ${fechaHora(o.fecha)}</b><small>${esc(o.texto)}</small></div></li>`).join('')}</ul></section>` : ''}
      ${pedidas.length ? `<section class="bloque"><div class="bloque-h"><h2>Piezas pedidas desde esta visita</h2></div><ul class="lista">${pedidas.map(x => `<li><div><b>${esc(x.pieza)}</b><small class="mono">${x.numero}</small></div>${estado(x)}</li>`).join('')}</ul></section>` : ''}
      ${enCurso ? formCampo(c, e) : ''}
      ${c.tipo === 'visita' && c.estado !== 'cerrado' ? pieza(c) : ''}
      ${enCurso ? `<div class="barra-fija">${c.estado === 'asignada' ? `<button type="button" class="btn btn-p btn-block" data-accion="llegue" data-caso="${c.id}">Llegué al sitio</button>` : `<button type="button" class="btn btn-block" data-accion="irAInforme">Guardar o finalizar informe</button>`}</div>` : ''}
    </div>`;
  }

  /* Códigos, ficha técnica e historial del equipo: lo mismo en una visita que en el taller */
  function fichaEquipo(c, e) {
    const historial = S.casosEquipo(e.id).filter(x => x.id !== c.id).sort((a, b) => b.creado.localeCompare(a.creado)), piezas = S.historialPiezas(e.id);
    return `${bloque('Códigos de activación', e.codigos.length ? `<ul class="codigos">${e.codigos.map(k => `<li><span><small>${esc(k.tipo)}</small><b class="mono">${esc(k.codigo)}</b></span><button type="button" class="btn btn-sm" data-accion="copiar" data-texto="${esc(k.codigo)}">${icono('copiar')}Copiar</button></li>`).join('')}</ul>` : '<p class="nada">Sin códigos cargados.</p>', true)}
    ${bloque('Ficha técnica', kv([['Modelo', esc(e.modelo)], ['Serie', `<span class="mono">${esc(e.serie)}</span>`], ['Lote', `<span class="mono">${esc(e.lote)}</span>`], ['Garantía', S.garantiaVigente(e) ? chip('Activa hasta ' + fecha(e.garantiaHasta), 'ok') : chip('Vencida el ' + fecha(e.garantiaHasta), 'peligro')], ['Uso acumulado', `${U.num(e.uso)} h`], ['Cabezal colocado', e.cabezal ? fecha(e.cabezal) : '—']]))}
    ${bloque(`Historial del equipo (${historial.length})`, (piezas.length ? `<p class="ayuda">Piezas cambiadas por garantía: ${piezas.map(x => `${esc(x.pieza)} (${fecha(x.envio.recibido)})`).join(', ')}.</p>` : '') + (historial.length ? `<ul class="lista">${historial.map(h => `<li><div><b>${fecha(h.creado)} · ${esc(S.TIPOS[h.tipo].corto)}: ${esc(S.titulo(h))}</b><small>${esc(h.observaciones.length ? h.observaciones[h.observaciones.length - 1].texto : h.resolucion || h.descripcion)}</small></div>${estado(h)}</li>`).join('')}</ul>` : '<p class="nada">Sin antecedentes.</p>'))}`;
  }

  function detalleTaller(numero) {
    const c = S.caso(numero);
    if (!c || c.tipo !== 'taller' || c.tecnicoId !== App.estado.tecnico) return `<div class="angosto">${vacio('Ese equipo no está a tu cargo en el taller.', `<a class="btn" href="${BASE}">Volver a mis visitas</a>`)}</div>`;
    const e = S.equipo(c.equipoId), t = c.taller, cl = S.cliente(c.clienteId), repuestos = t.repuestos.filter(r => r.estado !== 'liberado');
    return `<div class="angosto"><a class="volver" href="${BASE}">${icono('volver')}Mis visitas</a>
      ${App.miniatura(e, 'vitrina-foto')}
      <header class="campo-h"><p class="chips">${prioridad(c.prioridad)}${estado(c)}</p><h1>${esc(e.modelo)}</h1><p>${esc(cl.nombre)} · <span class="mono">${c.numero}</span></p><p class="cuando">${icono('reloj')}${t.prometido ? `Entrega prometida: ${dia(t.prometido)}` : 'Sin fecha de entrega'}</p></header>
      <section class="bloque"><div class="bloque-h"><h2>Qué pasa</h2></div><p class="descripcion">${esc(c.descripcion)}</p>${c.adjuntos.length ? UI.adjuntos(c.adjuntos) : ''}</section>
      ${bloque('En el taller', kv([['Dónde está', esc(t.ubicacion)], ['Ingresó', fechaHora(t.ingreso)], ['Qué dejó', t.accesorios.concat(t.otros || []).map(esc).join(', ') || 'Solo el equipo'], ['Estado al ingresar', esc(t.estadoFisico) || 'Sin observaciones'], ['Cobertura', c.cobertura === 'garantia' ? 'En garantía' : t.sinCargo ? 'Sin cargo' : 'A cargo del cliente']]), true)}
      ${t.diagnostico ? `<section class="bloque"><div class="bloque-h"><h2>Diagnóstico</h2></div><p class="descripcion">${esc(t.diagnostico)}</p></section>` : ''}
      ${repuestos.length ? bloque(`Repuestos (${repuestos.length})`, `<ul class="lista">${repuestos.map(r => `<li><div><b>${esc(r.pieza)} × ${r.cantidad}</b></div>${chip(...S.ESTADO_REP[r.estado])}</li>`).join('')}</ul>`, true) : ''}
      ${t.reparaciones.length ? bloque('Reparaciones anotadas', `<ul class="lista">${t.reparaciones.map(r => `<li><div><b>${fecha(r.fecha)} · ${U.num(r.horas)} h</b><small>${esc(r.trabajo)}</small></div></li>`).join('')}</ul>`, true) : ''}
      ${c.mensajes.some(m => m.canal === 'interno') ? bloque('Notas internas de Ricser', UI.hilo(c.mensajes.filter(m => m.canal === 'interno')), true) : ''}
      ${c.observaciones.length ? `<section class="bloque"><div class="bloque-h"><h2>Lo que ya anotaste</h2></div><ul class="lista">${c.observaciones.map(o => `<li><div><b>${esc(o.quien)} · ${fechaHora(o.fecha)}</b><small>${esc(o.texto)}</small></div></li>`).join('')}</ul></section>` : ''}
      ${[...S.EN_BANCO, 'listo'].includes(c.estado) ? `<section class="bloque" id="nota-taller"><div class="bloque-h"><h2>Anotar en el taller</h2></div>
        <form data-form="notaTaller" data-caso="${c.id}" class="apilado">
          <label class="campo"><span>Qué encontraste o qué hiciste</span><textarea name="texto" rows="4" data-borrador="nt_${c.id}:t" placeholder="Ej.: rodamiento con juego; falta el sensor"></textarea></label>
          <p class="ayuda">Coordinación lo ve en el caso y lo usa para el diagnóstico o el presupuesto.</p>
          <p class="error" data-error role="alert"></p><button class="btn btn-p">Guardar nota</button>
        </form></section>` : ''}
      ${fichaEquipo(c, e)}
    </div>`;
  }
  App.formularios.notaTaller = f => UI.resolver(f, S.notaTaller(f.dataset.caso, UI.datos(f).texto, yo()), { limpiar: 'nt_' + f.dataset.caso, toast: 'Anotado. Coordinación ya lo ve.' });

  function formCampo(c, e) {
    const k = 'inf_' + c.id;
    return `<section class="bloque" id="informe"><div class="bloque-h"><h2>Informe de visita</h2></div>
      <form data-form="informe" data-caso="${c.id}" class="apilado">
        <label class="campo"><span>Observaciones</span><textarea name="observaciones" rows="4" data-borrador="${k}:obs" placeholder="Qué encontraste, qué hiciste, qué falta"></textarea></label>
        ${UI.selector(k)}
        ${UI.opciones('operacion', [['operativo', 'Operativo'], ['con-fallas', 'Con fallas'], ['detenido', 'Detenido', '', 'alta']], App.borradores[k + ':op'] || '', { leyenda: 'Al finalizar, el equipo queda', borrador: k + ':op' })}
        <p class="error" data-error role="alert"></p>
        <div class="dos-botones"><button class="btn" name="modo" value="guardar">Guardar avance</button><button class="btn btn-p" name="modo" value="finalizar">Finalizar visita</button></div>
      </form></section>`;
  }
  function pieza(c) {
    const k = 'pz_' + c.id;
    if (formPieza !== c.id) return `<button type="button" class="btn btn-block" data-accion="abrirPieza" data-caso="${c.id}">${icono('mas')}Pedir una pieza por garantía</button>`;
    return `<section class="bloque"><div class="bloque-h"><h2>Pedir pieza por garantía</h2><button type="button" class="btn-link" data-accion="abrirPieza" data-caso="">Cancelar</button></div>
      <form data-form="pieza" data-caso="${c.id}" class="apilado">
        <p class="ayuda">Queda vinculado a esta visita y al equipo <span class="mono">${esc(S.equipo(c.equipoId).serie)}</span>. Coordinación lo deriva a la fábrica.</p>
        <label class="campo"><span>Pieza</span><select name="pieza" data-borrador="${k}:p">${UI.select([['', 'Elegí la pieza'], ...S.PIEZAS.map(p => [p, p]), ['__otra', 'Otra']], '')}</select></label>
        <label class="campo"><span>Si es otra, cuál</span><input name="otra" data-borrador="${k}:o"></label>
        <label class="campo"><span>Descripción técnica de la falla</span><textarea name="descripcion" rows="3" data-borrador="${k}:d"></textarea></label>
        ${UI.selector(k, { soloMedia: true })}
        <p class="error" data-error role="alert"></p><button class="btn btn-p">Enviar pedido de pieza</button>
      </form></section>`;
  }
  App.acciones.abrirPieza = el => { formPieza = el.dataset.caso; App.pintar(); };
  App.acciones.llegue = async el => { const r = await S.llegarASitio(el.dataset.caso, yo()); UI.toast(r.error || 'Llegada registrada'); };
  App.acciones.irAInforme = () => { const el = document.getElementById('informe'); el.scrollIntoView({ behavior: 'smooth' }); el.querySelector('textarea').focus({ preventScroll: true }); };
  App.formularios.informe = (f, ev) => {
    const d = UI.datos(f), k = 'inf_' + f.dataset.caso, finalizar = !!(ev.submitter && ev.submitter.value === 'finalizar');
    return UI.resolver(f, S.cargarInforme(f.dataset.caso, { observaciones: d.observaciones, operacion: d.operacion, archivos: App.archivos[k], finalizar }, yo()), { limpiar: k, toast: finalizar ? 'Visita finalizada. Coordinación ya la ve.' : 'Avance guardado' });
  };
  App.formularios.pieza = async f => {
    const d = UI.datos(f), k = 'pz_' + f.dataset.caso;
    const r = await S.pedirPieza(f.dataset.caso, { pieza: d.pieza === '__otra' ? d.otra : d.pieza, descripcion: d.descripcion, archivos: App.archivos[k] }, yo());
    if (r.error) return UI.fallo(f, r.error);
    UI.limpiar(k); formPieza = '';
    UI.toast(`Pedido enviado: ${r.caso.numero}`, { tono: 'ok' });
    App.pintar();
  };

  App.vistas.tecnicos = ruta => (ruta.seccion === 'visita' && ruta.id ? detalle(ruta.id) : ruta.seccion === 'taller' && ruta.id ? detalleTaller(ruta.id) : lista());
})();
