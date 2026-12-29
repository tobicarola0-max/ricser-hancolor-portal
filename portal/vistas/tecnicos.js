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

  /* Los archivos del pedido. Las fotos que saca el técnico van aparte, en el registro gráfico */
  const loQueMandaron = c => { const l = c.adjuntos.filter(a => !a.etapa); return l.length ? UI.adjuntos(l) : ''; };

  function lista() {
    const t = S.usuario(App.estado.tecnico), todos = misCasos();
    const visitas = todos.filter(c => c.tipo === 'visita');
    const verPend = filtro === 'pendientes';
    const mostrar = visitas.filter(c => pendiente(c) === verPend).sort(verPend ? S.porUrgencia : (a, b) => b.creado.localeCompare(a.creado));
    const remotos = todos.filter(c => c.tipo === 'remoto' && pendiente(c)).sort((a, b) => a.turno.localeCompare(b.turno)), taller = enTaller();
    return `<div class="angosto"><header class="pagina-h"><div><h1>Mis visitas</h1><p>${esc(t.nombre)}${t.zona ? ` · ${esc(t.zona)}` : ''}</p></div><a class="btn btn-sm" href="${BASE}/consultas">${icono('usuario')}Consultas entre técnicos${abiertas().length ? ` <span class="mono">${abiertas().length}</span>` : ''}</a></header>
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
      <section class="bloque"><div class="bloque-h"><h2>Qué pasa</h2></div><p class="descripcion">${esc(c.descripcion) || esc(c.subtipo)}</p>${loQueMandaron(c)}</section>
      ${bloque('Datos previos de instalación', kv([['Estado del lugar', esc(e.pre.estadoLugar)], ['Requisitos eléctricos', esc(e.pre.electrico)], ['Espacio', esc(e.pre.espacio)], ['Observaciones', esc(e.pre.observaciones)]]), true)}
      ${fichaEquipo(c, e)}
      ${c.mensajes.some(m => m.canal === 'interno') ? bloque('Notas internas de Ricser', UI.hilo(c.mensajes.filter(m => m.canal === 'interno')), true) : ''}
      ${c.observaciones.length ? `<section class="bloque"><div class="bloque-h"><h2>Lo que ya cargaste</h2></div><ul class="lista">${c.observaciones.map(o => `<li><div><b>${esc(o.quien)} · ${fechaHora(o.fecha)}</b><small>${esc(o.texto)}</small></div></li>`).join('')}</ul></section>` : ''}
      ${pedidas.length ? `<section class="bloque"><div class="bloque-h"><h2>Reportes de garantía de este servicio</h2></div><ul class="lista">${pedidas.map(x => `<li><div><b>${esc(x.pieza)}</b><small class="mono">${x.numero}</small></div>${estado(x)}</li>`).join('')}</ul></section>` : ''}
      ${(c.tipo === 'visita' && S.abierto(c)) || c.adjuntos.some(a => a.etapa) ? registro(c, enCurso) : ''}
      ${enCurso ? formCampo(c, e) : ''}
      ${c.tipo === 'remoto' && c.estado === 'agendado' ? cierreSimple(c, 'Cerrar el soporte', 'Qué hiciste en la conexión y cómo quedó') : ''}
      ${S.abierto(c) && ['asignada', 'en_sitio', 'informada', 'agendado'].includes(c.estado) ? garantia(c) : ''}
      ${S.abierto(c) ? consultarBtn(c) : ''}
      ${enCurso ? `<div class="barra-fija">${c.estado === 'asignada' ? `<button type="button" class="btn btn-p btn-block" data-accion="llegue" data-caso="${c.id}">Llegué al sitio</button>` : `<button type="button" class="btn btn-block" data-accion="irAInforme">Guardar avance o cerrar el caso</button>`}</div>` : ''}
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
      <section class="bloque"><div class="bloque-h"><h2>Qué pasa</h2></div><p class="descripcion">${esc(c.descripcion)}</p>${loQueMandaron(c)}</section>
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
      ${registro(c, S.EN_BANCO.includes(c.estado))}
      ${cierreTallerHTML(c)}
      ${reportes(c)}
      ${S.EN_BANCO.includes(c.estado) ? garantia(c) : ''}
      ${consultarBtn(c)}
      ${fichaEquipo(c, e)}
    </div>`;
  }
  App.formularios.notaTaller = f => UI.resolver(f, S.notaTaller(f.dataset.caso, UI.datos(f).texto, yo()), { limpiar: 'nt_' + f.dataset.caso, toast: 'Anotado. Coordinación ya lo ve.' });

  function formCampo(c, e) {
    const k = 'inf_' + c.id;
    return `<section class="bloque" id="informe"><div class="bloque-h"><h2>Informe y cierre</h2></div>
      <form data-form="informe" data-caso="${c.id}" class="apilado">
        <label class="campo"><span>Observaciones</span><textarea name="observaciones" rows="4" data-borrador="${k}:obs" placeholder="Qué encontraste, qué hiciste, qué falta"></textarea></label>
        ${UI.selector(k)}
        ${UI.opciones('operacion', [['operativo', 'Operativo'], ['con-fallas', 'Con fallas'], ['detenido', 'Detenido', '', 'alta']], App.borradores[k + ':op'] || '', { leyenda: 'Al cerrar, el equipo queda', borrador: k + ':op' })}
        <p class="error" data-error role="alert"></p>
        <div class="dos-botones"><button class="btn" name="modo" value="guardar">Guardar avance</button><button class="btn btn-p" name="modo" value="cerrar">Cerrar caso</button></div>
      </form></section>`;
  }
  /* ---------- Reporte de petición por garantía: llega a la vez a Coordinación y a HanColor ---------- */
  function garantia(c) {
    const k = 'gt_' + c.id;
    if (formPieza !== c.id) return `<button type="button" class="btn btn-block" data-accion="abrirPieza" data-caso="${c.id}">${icono('mas')}Reporte de petición por garantía</button>`;
    return `<section class="bloque"><div class="bloque-h"><h2>Reporte de petición por garantía</h2><button type="button" class="btn-link" data-accion="abrirPieza" data-caso="">Cancelar</button></div>
      <form data-form="garantia" data-caso="${c.id}" class="apilado">
        <p class="ayuda">Llega a la vez a Coordinación y a HanColor, con el equipo <span class="mono">${esc(S.equipo(c.equipoId).serie)}</span>. HanColor ve la pieza, la falla y las fotos: no escribas datos del cliente.</p>
        <label class="campo"><span>Pieza</span><select name="pieza" data-borrador="${k}:p">${UI.select([['', 'Elegí la pieza'], ...S.PIEZAS.map(p => [p, p]), ['__otra', 'Otra']], '')}</select></label>
        <label class="campo"><span>Si es otra, cuál</span><input name="otra" data-borrador="${k}:o"></label>
        <label class="campo"><span>Motivo del reclamo</span><input name="motivo" data-borrador="${k}:m" placeholder="Ej.: falla a los tres meses de instalado"></label>
        <label class="campo"><span>Qué falla (lo lee HanColor)</span><textarea name="falla" rows="3" data-borrador="${k}:d"></textarea></label>
        ${UI.selector(k, { soloMedia: true })}
        <p class="error" data-error role="alert"></p><button class="btn btn-p">Enviar el reporte</button>
      </form></section>`;
  }
  App.formularios.garantia = async f => {
    const d = UI.datos(f), k = 'gt_' + f.dataset.caso;
    const r = await S.reportarGarantia(f.dataset.caso, { pieza: d.pieza === '__otra' ? d.otra : d.pieza, motivo: d.motivo, falla: d.falla, archivos: App.archivos[k] }, yo());
    if (r.error) return UI.fallo(f, r.error);
    UI.limpiar(k); formPieza = '';
    UI.toast(`Reporte enviado: ${r.caso.numero}. Ya lo ven Coordinación y HanColor.`, { tono: 'ok' });
    App.pintar();
  };
  const reportes = c => { const l = S.db.casos.filter(x => x.origenId === c.id); return l.length ? `<section class="bloque"><div class="bloque-h"><h2>Reportes de garantía de este servicio</h2></div><ul class="lista">${l.map(x => `<li><div><b>${esc(x.pieza)}</b><small class="mono">${x.numero}</small></div>${estado(x)}</li>`).join('')}</ul></section>` : ''; };

  /* ---------- Registro gráfico: cómo encontraste el equipo y cómo lo dejaste. Lo ve Coordinación, no el cliente ---------- */
  const registro = (c, puede) => `<section class="bloque" id="registro"><div class="bloque-h"><h2>Registro gráfico</h2></div><div class="apilado">
    ${Object.entries(S.ETAPAS).map(([etapa, titulo]) => {
      const fotos = c.adjuntos.filter(a => a.etapa === etapa), k = `${etapa}_${c.id}`;
      return `<div class="etapa"><h3>${titulo}</h3>${fotos.length ? UI.adjuntos(fotos) : `<p class="nada">${!puede ? 'Sin fotos.' : etapa === 'antes' ? 'Sacale fotos al equipo como lo encontraste.' : 'Sacale fotos al terminar.'}</p>`}
        ${puede ? `<form data-form="fotos" data-caso="${c.id}" data-etapa="${etapa}" class="apilado">${UI.selector(k, { soloMedia: true })}<p class="error" data-error role="alert"></p><button class="btn btn-sm">Guardar las fotos</button></form>` : ''}</div>`;
    }).join('')}</div></section>`;
  App.formularios.fotos = f => { const k = `${f.dataset.etapa}_${f.dataset.caso}`; return UI.resolver(f, S.cargarFotos(f.dataset.caso, f.dataset.etapa, App.archivos[k], yo()), { limpiar: k, toast: 'Fotos guardadas: Coordinación ya las ve' }); };

  /* ---------- Cierre del caso: no se archiva, le llega a Coordinación para la devolución al cliente ---------- */
  const fotosDe = (c, etapa) => c.adjuntos.filter(a => a.etapa === etapa).length;
  /* Las eligió pero no las guardó: si el caso se cierra, se pierden */
  const sinGuardar = id => Object.keys(S.ETAPAS).some(etapa => (App.archivos[`${etapa}_${id}`] || []).length);
  const FALTA_GUARDAR = 'Elegiste fotos en el registro gráfico y todavía no las guardaste. Tocá «Guardar las fotos» o quitalas antes de cerrar.';
  const cierreSimple = (c, titulo, ayuda) => `<section class="bloque"><div class="bloque-h"><h2>${titulo}</h2></div><form data-form="cerrarTec" data-caso="${c.id}" class="apilado">
      <label class="campo"><span>${ayuda}</span><textarea name="resumen" rows="3" data-borrador="ct_${c.id}:r"></textarea></label>
      ${c.tipo === 'taller' && !fotosDe(c, 'despues') ? '<p class="alerta t-aviso">Todavía no cargaste fotos del estado final.</p>' : ''}
      <p class="ayuda">No se archiva: Coordinación revisa, le hace la devolución al cliente y lo archiva.</p><p class="error" data-error role="alert"></p><button class="btn btn-p">Cerrar caso</button></form></section>`;
  App.formularios.cerrarTec = f => (sinGuardar(f.dataset.caso) ? UI.fallo(f, FALTA_GUARDAR) : UI.resolver(f, S.cerrarCasoTecnico(f.dataset.caso, { resumen: UI.datos(f).resumen }, yo()), { limpiar: 'ct_' + f.dataset.caso, toast: 'Caso cerrado: le llegó a Coordinación para la devolución' }));
  const cierreTallerHTML = c => (c.taller.cierreTecnico ? `<p class="alerta t-ok">${icono('ok')}<span><b>Cerraste este trabajo</b> ${U.hace(c.taller.cierreTecnico.fecha)}. Coordinación lo revisa y le avisa al cliente.</span></p>`
    : S.EN_BANCO.includes(c.estado) ? cierreSimple(c, 'Cerrar el trabajo', 'Qué reparaste y cómo quedó el equipo') : '');
  let cierre = null;
  function confirmarCierre(f, d) {
    const c = S.caso(f.dataset.caso), antes = fotosDe(c, 'antes'), despues = fotosDe(c, 'despues');
    if (!String(d.resumen || '').trim()) return UI.fallo(f, 'Para cerrar, escribí qué hiciste y cómo quedó el equipo.');
    if (!d.operacion) return UI.fallo(f, 'Indicá en qué estado queda el equipo.');
    if (sinGuardar(c.id)) return UI.fallo(f, FALTA_GUARDAR);
    cierre = { id: c.id, d };
    UI.modal({ titulo: `Cerrar ${c.numero}`, cuerpo: () => `<form data-form="cerrarConfirmado" class="apilado"><p>Así le llega a Coordinación, que hace la devolución al cliente y archiva el servicio.</p>
      ${kv([['Qué hiciste', esc(d.resumen)], ['El equipo queda', esc({ operativo: 'Operativo', 'con-fallas': 'Con fallas', detenido: 'Detenido' }[d.operacion])], ['Fotos del estado inicial', `<span class="mono">${antes}</span>`], ['Fotos del estado final', `<span class="mono">${despues}</span>`]])}
      ${despues ? '' : '<p class="alerta t-aviso">No cargaste fotos del estado final. Podés cerrar igual, pero conviene sumarlas.</p>'}
      <p class="error" data-error role="alert"></p><button class="btn btn-p">Sí, cerrar el caso</button></form>` });
    return false;
  }
  App.formularios.cerrarConfirmado = f => {
    const { id, d } = cierre, k = 'inf_' + id;
    return UI.resolver(f, S.cerrarCasoTecnico(id, d, yo()), { cerrar: true, limpiar: k, toast: 'Caso cerrado: le llegó a Coordinación para la devolución' });
  };

  /* ---------- Consultas entre técnicos: solo las ve el equipo técnico ---------- */
  const abiertas = () => S.db.consultasTec.filter(q => !q.resuelta);
  const consultarBtn = c => `<a class="btn btn-block" href="${BASE}/consultas?caso=${encodeURIComponent(c.numero)}">${icono('usuario')}Consultar a otros técnicos</a>`;
  const filaConsulta = q => {
    const n = S.respuestasDe(q.id).length;
    return `<li><a href="${BASE}/consultas/${q.id}" class="visita consulta">${App.miniatura({ modelo: q.modelo })}
      <span class="v-que"><b>${esc(q.modelo || 'Consulta general')}${q.pieza ? ` · ${esc(q.pieza)}` : ''}</b><small>${esc(q.quien)} · ${U.hace(q.fecha)}</small></span>${icono('ir')}
      <span class="q-texto">${esc(q.texto)}</span>
      <span class="chips">${q.resuelta ? chip('Resuelta', 'ok') : chip('Abierta', 'info')}${chip(n ? U.plural(n, 'respuesta', 'respuestas') : 'Sin respuestas', n ? 'acento' : 'neutro')}</span></a></li>`;
  };
  function consultas(ruta) {
    const mios = S.db.casos.filter(c => c.tecnicoId === App.estado.tecnico && S.abierto(c) && c.equipoId);
    const lista = S.db.consultasTec.slice().sort((a, b) => Number(a.resuelta) - Number(b.resuelta) || b.fecha.localeCompare(a.fecha));
    return `<div class="angosto"><a class="volver" href="${BASE}">${icono('volver')}Mis visitas</a>
      <header class="pagina-h"><div><h1>Consultas entre técnicos</h1><p>Solo las ve el equipo técnico de Ricser: ni los clientes ni HanColor.</p></div></header>
      <section class="bloque"><div class="bloque-h"><h2>Nueva consulta</h2></div><form data-form="consultaNueva" class="apilado">
        <label class="campo"><span>Sobre qué servicio</span><select name="casoId">${UI.select([['', 'Una consulta general'], ...mios.map(c => [c.id, `${c.numero} · ${S.equipo(c.equipoId).modelo}`])], ruta.query.caso || '')}</select></label>
        <label class="campo"><span>Qué querés consultar</span><textarea name="texto" rows="3" data-borrador="cq:t" placeholder="Ej.: el cabezal 2 deja líneas después de la limpieza, ¿a alguien le pasó?"></textarea></label>
        <p class="ayuda">Se comparte el modelo del equipo y la pieza, no los datos del cliente.</p>
        <p class="error" data-error role="alert"></p><button class="btn btn-p">Publicar la consulta</button></form></section>
      ${lista.length ? `<ul class="visitas">${lista.map(filaConsulta).join('')}</ul>` : vacio('Todavía no hay consultas.')}
    </div>`;
  }
  function consulta(id) {
    const q = S.consultaTec(id);
    if (!q) return `<div class="angosto">${vacio('No encontramos esa consulta.', `<a class="btn" href="${BASE}/consultas">Volver a las consultas</a>`)}</div>`;
    const rs = S.respuestasDe(q.id), mia = q.quienId === App.estado.tecnico;
    return `<div class="angosto"><a class="volver" href="${BASE}/consultas">${icono('volver')}Consultas</a>
      <header class="campo-h"><p class="chips">${q.resuelta ? chip('Resuelta', 'ok') : chip('Abierta', 'info')}</p><h1>${esc(q.modelo || 'Consulta general')}</h1><p>${esc(q.quien)} · ${fechaHora(q.fecha)}${q.pieza ? ` · ${esc(q.pieza)}` : ''}</p></header>
      <section class="bloque"><p class="descripcion">${esc(q.texto)}</p></section>
      <section class="bloque"><div class="bloque-h"><h2>Respuestas (${rs.length})</h2></div><div class="apilado respuestas">${UI.hilo(rs.map(r => ({ autor: r.quien, rol: '', fecha: r.fecha, texto: r.texto })), { nombre: 'Respuestas', vacio: 'Todavía nadie respondió.' })}
        <form data-form="consultaResponder" data-id="${q.id}" class="apilado"><label class="campo"><span>Tu respuesta</span><textarea name="texto" rows="3" data-borrador="rq_${q.id}:t" placeholder="Qué revisarías o qué te funcionó"></textarea></label><p class="error" data-error role="alert"></p><button class="btn btn-p">Responder</button></form></div></section>
      ${mia && !q.resuelta ? `<button type="button" class="btn btn-block" data-accion="consultaResuelta" data-id="${q.id}">Marcar como resuelta</button>` : ''}
    </div>`;
  }
  App.formularios.consultaNueva = f => { const d = UI.datos(f); return UI.resolver(f, S.abrirConsultaTec({ casoId: d.casoId, texto: d.texto }, yo()), { limpiar: 'cq', toast: 'Consulta publicada: la ven los demás técnicos' }); };
  App.formularios.consultaResponder = f => UI.resolver(f, S.responderConsultaTec(f.dataset.id, UI.datos(f).texto, yo()), { limpiar: 'rq_' + f.dataset.id, toast: 'Respuesta publicada' });
  App.acciones.consultaResuelta = async el => { const r = await S.resolverConsultaTec(el.dataset.id, yo()); UI.toast(r.error || 'Marcada como resuelta'); };
  App.acciones.abrirPieza = el => { formPieza = el.dataset.caso; App.pintar(); };
  App.acciones.llegue = async el => { const r = await S.llegarASitio(el.dataset.caso, yo()); UI.toast(r.error || 'Llegada registrada'); };
  App.acciones.irAInforme = () => { const el = document.getElementById('informe'); el.scrollIntoView({ behavior: 'smooth' }); el.querySelector('textarea').focus({ preventScroll: true }); };
  App.formularios.informe = (f, ev) => {
    const d = UI.datos(f), k = 'inf_' + f.dataset.caso;
    if (ev.submitter && ev.submitter.value === 'cerrar') return confirmarCierre(f, { resumen: d.observaciones, operacion: d.operacion, archivos: App.archivos[k] });
    return UI.resolver(f, S.cargarInforme(f.dataset.caso, { observaciones: d.observaciones, operacion: d.operacion, archivos: App.archivos[k], finalizar: false }, yo()), { limpiar: k, toast: 'Avance guardado' });
  };
  App.vistas.tecnicos = ruta => (ruta.seccion === 'visita' && ruta.id ? detalle(ruta.id) : ruta.seccion === 'taller' && ruta.id ? detalleTaller(ruta.id)
    : ruta.seccion === 'consultas' ? (ruta.id ? consulta(ruta.id) : consultas(ruta)) : lista());
})();
