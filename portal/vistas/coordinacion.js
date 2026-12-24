/* Espacio Coordinación (Matías y Rocío): control total. Es la única vista que muestra costos, cobros y la ficha interna
   completa. Los informes de gestión NO están acá: son del Administrador General. */
import { U } from '../util.js';
import { Catalogo } from '../catalogo.js';
import { Store } from '../almacen.js';
import { App, UI } from '../ui.js';
import { Recorrido } from '../recorrido.js';

(() => {
  const { esc, fecha, fechaHora, fechaHoraSeg, usd } = U;
  const S = Store;
  const { $, icono, chip, estado, prioridad, kv, vacio } = UI;
  const yo = () => App.actor();
  const BASE = '/coordinacion';
  const cabecera = App.cabeceraPagina, seccion = App.seccionHTML, tabla = App.tablaHTML;

  const linkCaso = c => `<a class="caso mono" href="${BASE}/casos/${c.numero}">${c.numero}</a>`;
  const linkCliente = id => `<a href="${BASE}/clientes/${id}">${esc(S.cliente(id).nombre)}</a>`;
  const garantiaChip = e => (S.garantiaVigente(e) ? chip('Garantía vigente', 'ok') : chip(e.garantiaHasta ? 'Garantía vencida' : 'Sin fecha de garantía', 'peligro'));
  const OPERACION = { operativo: ['Operativo', 'ok'], 'con-fallas': ['Con fallas', 'aviso'], detenido: ['Detenido', 'peligro'] };
  const operacionChip = e => chip(...OPERACION[e.operacion]);
  const recorrido = c => S.recorridoInterno(c);
  const conFoto = (e, texto) => `<span class="con-mini">${App.miniatura(e)}<span>${texto}</span></span>`;
  const IMPORTANCIA = { alta: ['Importancia alta', 'peligro'], media: ['Importancia media', 'aviso'], baja: ['Importancia baja', 'neutro'] };
  const botonWa = (c, texto = '') => `<button type="button" class="btn btn-sm btn-wa" data-accion="whatsapp" data-caso="${c.id}" aria-label="WhatsApp al cliente por ${c.numero}">${icono('whatsapp')}${texto}</button>`;
  const enCamino = () => S.db.casos.filter(c => c.estado === 'despachado').sort((a, b) => (a.envio.eta || '9').localeCompare(b.envio.eta || '9'));
  const listaEnCamino = () => { const l = enCamino(); return l.length ? `<ul class="viajes">${l.map(c => { const r = recorrido(c); return `<li><a href="${BASE}/casos/${c.numero}"><span class="viaje-t"><b class="mono">${c.numero}</b><span>${esc(S.cliente(c.clienteId).nombre)} · ${esc(S.titulo(c))}</span><small>${esc(r.donde)}${c.envio.guia ? ' · ' + esc(c.envio.guia) : ''}</small></span>${Recorrido.riel(r)}</a></li>`; }).join('')}</ul>` : vacio('No hay envíos en camino.'); };

  const filaCaso = (c, sinCliente) => {
    const e = c.equipoId ? S.equipo(c.equipoId) : null;
    return { href: `${BASE}/casos/${c.numero}`, celdas: [
      `<span class="caso">${linkCaso(c)}${c.fueraDeHorario ? ` <span class="fh" title="Llegó fuera de horario">${icono('reloj')}</span>` : ''}</span>`,
      prioridad(c.prioridad),
      `<b>${esc(S.TIPOS[c.tipo].corto)}</b><small>${esc(S.titulo(c))}</small>`,
      sinCliente ? (e ? conFoto(e, `${esc(e.modelo)}<small class="mono">${esc(e.serie)}</small>`) : 'Sin equipo') : conFoto(e, `${App.estrella(c.clienteId)}${esc(S.cliente(c.clienteId).nombre)}<small>${e ? esc(e.modelo) : 'Sin equipo'}</small>`),
      estado(c),
      c.tecnicoId ? esc(S.nombreTecnico(c.tecnicoId)) : '<span class="tenue">—</span>',
      c.turno && S.abierto(c) ? `${fechaHora(c.turno)}<small>turno</small>` : `${fecha(c.creado)}<small>creado</small>`,
    ] };
  };
  const tablaCasos = (lista, o = {}) => tabla(['N° de caso', 'Urgencia', 'Tipo', o.sinCliente ? 'Equipo' : 'Cliente', 'Estado', 'Técnico', 'Fecha'], lista.map(c => filaCaso(c, o.sinCliente)), { vacio: o.vacio || 'No hay casos.' });

  /* ---------- Bandeja: lo del día, sin ruido ---------- */
  let cartera = 'mios';
  const deMiCartera = c => cartera === 'todos' || c.coordinadorId === App.estado.coord;
  const filaAtender = c => {
    const m = S.motivo(c), cl = S.cliente(c.clienteId);
    return `<li class="u-${c.prioridad}${S.esPrioridad(c) ? ' vip' : ''}">
      <a class="at-a" href="${BASE}/casos/${c.numero}"><span class="at-t">${App.estrella(c.clienteId)}<b>${esc(cl.nombre)}</b><span class="mono">${c.numero}</span></span>
        <span class="at-m">${esc(m.texto)}</span>
        <small>${esc(S.TIPOS[c.tipo].corto)} · ${esc(S.titulo(c))} · urgencia ${S.PRIORIDADES[c.prioridad].toLowerCase()} · ${U.hace(S.esperaDesde(c))}</small></a>
      <span class="at-acc">${c.avisoCliente ? botonWa(c) : ''}<a class="btn btn-sm${m.accion === 'Abrir' ? '' : ' btn-p'}" href="${BASE}/casos/${c.numero}">${m.accion}</a></span></li>`;
  };
  function bandeja() {
    const yoU = S.usuario(App.estado.coord);
    const abiertos = S.db.casos.filter(c => S.abierto(c) && deMiCartera(c));
    const atender = abiertos.filter(c => S.grupo(c) === 'atender').sort(S.porImportancia);
    const avisar = abiertos.filter(c => c.avisoCliente).sort((a, b) => a.avisoCliente.desde.localeCompare(b.avisoCliente.desde));
    const agenda = abiertos.filter(c => c.turno && ['asignada', 'agendado', 'en_sitio'].includes(c.estado)).sort((a, b) => a.turno.localeCompare(b.turno));
    const cola = S.colaFueraDeHorario().filter(x => cartera === 'todos' || S.cliente(x.clienteId).coordinadorId === App.estado.coord);
    const recs = recordatoriosEnvios().filter(r => deMiCartera(S.caso(r.casoId)));
    const taller = App.alertasTaller(cartera === 'mios' ? App.estado.coord : '');
    return `<header class="pagina-h"><div><h1>Hola, ${esc(yoU.nombre)}</h1><p>${U.diaLargo(new Date())} · ${U.plural(abiertos.length, 'caso abierto', 'casos abiertos')} ${cartera === 'mios' ? 'en tu cartera' : 'en total'}</p></div>
        <div class="acciones"><div class="seg" role="group" aria-label="Qué casos ver">${[['mios', 'Mi cartera'], ['todos', 'Todos']].map(([v, t]) => `<button type="button" data-accion="cartera" data-v="${v}" aria-pressed="${cartera === v}">${t}</button>`).join('')}</div><button type="button" class="btn btn-p" data-accion="buscar">${icono('mas')}Nuevo caso</button></div></header>
      <div class="band">
        <section class="bloque band-atender"><div class="bloque-h"><h2>Para atender <span class="mono cuenta-h">${atender.length}</span></h2><small>Clientes prioridad primero, después la urgencia y quién espera hace más.</small></div>
          ${atender.length ? `<ol class="atender">${atender.map(filaAtender).join('')}</ol>` : vacio('Nada pendiente en tu bandeja.')}</section>
        <div class="band-lado">
          ${seccion('Agenda', agenda.length ? `<ul class="agenda">${agenda.slice(0, 5).map(c => `<li><a href="${BASE}/casos/${c.numero}"><span class="ag-f"><b>${U.dia(c.turno)}</b><span class="mono">${U.hora(c.turno)}</span></span><span><b>${esc(c.tecnicoId ? S.nombreTecnico(c.tecnicoId) : 'Sin técnico')}</b><small>${esc(S.TIPOS[c.tipo].corto)} · ${esc(S.cliente(c.clienteId).nombre)}</small></span></a></li>`).join('')}</ul>` : '<p class="nada">Sin turnos.</p>')}
          ${seccion('Avisar por WhatsApp', avisar.length ? `<ul class="lista">${avisar.map(c => `<li><div><b>${App.estrella(c.clienteId)}${esc(S.cliente(c.clienteId).nombre)}</b><small><span class="mono">${c.numero}</span> · ${esc(c.avisoCliente.motivo)} · ${U.hace(c.avisoCliente.desde)}</small></div>${botonWa(c, 'Avisar')}</li>`).join('')}</ul>` : '<p class="nada">Los clientes están al día.</p>')}
          ${seccion('Fuera de horario', cola.length ? `<ol class="lista">${cola.slice(0, 3).map(x => `<li><div><b>${App.estrella(x.clienteId)}${esc(S.cliente(x.clienteId).nombre)}</b><small>${esc(x.texto)}</small><span class="chips">${chip(...IMPORTANCIA[x.imp.nivel])}</span></div></li>`).join('')}</ol>` : '<p class="nada">No hay nada en cola.</p>', `<a class="btn-link" href="${BASE}/consultas">Ver ${cola.length > 3 ? `las ${cola.length}` : 'la cola'}</a>`)}
          ${recs.length ? `<a class="aviso-recs" href="${BASE}/envios">${icono('alerta')}<span><b>${U.plural(recs.length, 'recordatorio', 'recordatorios')}</b> de garantías y envíos</span>${icono('ir')}</a>` : ''}
          ${taller.length ? `<a class="aviso-recs" href="${BASE}/taller">${icono('herramienta')}<span><b>${U.plural(taller.length, 'equipo', 'equipos')} del taller</b> para resolver</span>${icono('ir')}</a>` : ''}
        </div>
      </div>`;
  }
  App.acciones.cartera = el => { cartera = el.dataset.v; App.pintar(); };

  /* ---------- Casos: lista y tablero ---------- */
  const filtros = { q: '', tipo: '', grupo: '', tecnico: '', prioridad: '', coord: '', clientes: '', cliente: '', enTaller: false, cerrados: false, modo: 'lista' };
  /* Físicamente en el taller: desde que entró hasta que el cliente lo retira */
  const EN_EL_TALLER = ['ingresado', 'diagnostico', 'presupuesto', 'repuesto', 'reparacion', 'prueba', 'listo'];
  const filtrar = () => {
    const q = U.clave(filtros.q);
    return S.db.casos.filter(c => {
      if (!filtros.cerrados && !S.abierto(c) && !q) return false;
      if (filtros.tipo && c.tipo !== filtros.tipo) return false;
      if (filtros.grupo && S.grupo(c) !== filtros.grupo) return false;
      if (filtros.tecnico && (filtros.tecnico === 'ninguno' ? c.tecnicoId : c.tecnicoId !== filtros.tecnico)) return false;
      if (filtros.prioridad && c.prioridad !== filtros.prioridad) return false;
      if (filtros.coord && c.coordinadorId !== filtros.coord) return false;
      if (filtros.clientes === 'prioridad' && !S.esPrioridad(c)) return false;
      if (filtros.cliente && c.clienteId !== filtros.cliente) return false;
      if (filtros.enTaller && !(c.tipo === 'taller' && EN_EL_TALLER.includes(c.estado))) return false;
      if (q) {
        const e = c.equipoId ? S.equipo(c.equipoId) : {};
        return [c.numero, S.cliente(c.clienteId).nombre, e.serie, e.modelo, c.envio && c.envio.pedido, c.envio && c.envio.guia, c.pieza].some(v => v && U.clave(v).includes(q));
      }
      return true;
    }).sort((a, b) => Number(!S.abierto(a)) - Number(!S.abierto(b)) || (S.abierto(a) ? S.porImportancia(a, b) : b.creado.localeCompare(a.creado)));
  };
  const resultados = () => {
    const lista = filtrar();
    const cuenta = `<p class="cuenta" aria-live="polite">${U.plural(lista.length, 'caso', 'casos')}</p>`;
    if (filtros.modo === 'lista') return cuenta + tablaCasos(lista, { vacio: 'Ningún caso coincide con los filtros.' });
    return cuenta + `<div class="tablero">${S.GRUPOS.map(([g, nombre]) => {
      const col = lista.filter(c => S.grupo(c) === g);
      return `<section class="col"><h2>${nombre} <span class="mono">${col.length}</span></h2>${col.map(c => `<a class="tarjeta" href="${BASE}/casos/${c.numero}"><span class="t-h"><span class="mono">${c.numero}</span>${prioridad(c.prioridad)}</span><b>${App.estrella(c.clienteId)}${esc(S.cliente(c.clienteId).nombre)}</b><small>${esc(S.TIPOS[c.tipo].corto)} · ${esc(S.titulo(c))}</small><span class="t-f">${estado(c)}${c.tecnicoId ? `<small>${esc(S.nombreTecnico(c.tecnicoId))}</small>` : ''}</span></a>`).join('') || '<p class="nada">Nada acá.</p>'}</section>`;
    }).join('')}</div>`;
  };
  function casos(ruta) {
    if (ruta.query.prioridad) { filtros.prioridad = ruta.query.prioridad; history.replaceState(null, '', `${BASE}/casos`); }
    const sel = (k, nombre, lista) => `<label class="campo"><span>${nombre}</span><select data-cambio="filtroCaso" data-k="${k}">${UI.select(lista, filtros[k])}</select></label>`;
    return cabecera('Casos', 'Todos los pedidos, reclamos y servicios. Los clientes prioridad van primero.', `<div class="seg" role="group" aria-label="Modo de vista">${[['lista', 'Lista'], ['tablero', 'Tablero']].map(([v, t]) => `<button type="button" data-accion="modoCasos" data-v="${v}" aria-pressed="${filtros.modo === v}">${t}</button>`).join('')}</div><button type="button" class="btn btn-p" data-accion="buscar">${icono('mas')}Nuevo caso</button>`) +
      `<div class="filtros">
        <label class="campo crece"><span>Buscar</span><input type="search" id="filtro-q" value="${esc(filtros.q)}" data-entrada="filtroQ" placeholder="N° de caso, pedido, guía, cliente o serie"></label>
        ${sel('tipo', 'Tipo', [['', 'Todos'], ...Object.entries(S.TIPOS).map(([k, t]) => [k, t.nombre])])}
        ${sel('grupo', 'Estado', [['', 'Todos'], ...S.GRUPOS])}
        ${sel('tecnico', 'Técnico', [['', 'Todos'], ['ninguno', 'Sin asignar'], ...S.tecnicos().map(t => [t.id, t.nombre])])}
        ${sel('prioridad', 'Urgencia', [['', 'Todas'], ...Object.entries(S.PRIORIDADES)])}
        ${sel('coord', 'Coordinador', [['', 'Todos'], ...S.coordinadores().map(u => [u.id, u.nombre])])}
        ${sel('cliente', 'Cliente', [['', 'Todos'], ...S.db.clientes.slice().sort((a, b) => a.nombre.localeCompare(b.nombre)).map(x => [x.id, x.nombre])])}
        ${sel('clientes', 'Clase', [['', 'Todos'], ['prioridad', 'Solo prioridad']])}
        <label class="check"><input type="checkbox" data-cambio="filtroTaller"${filtros.enTaller ? ' checked' : ''}>Solo equipos en el taller</label>
        <label class="check"><input type="checkbox" data-cambio="filtroCerrados"${filtros.cerrados ? ' checked' : ''}>Incluir cerrados</label>
      </div><div id="res-casos">${resultados()}</div>`;
  }
  const repintarResultados = () => { $('#res-casos').innerHTML = resultados(); };
  App.entradas.filtroQ = el => { filtros.q = el.value; repintarResultados(); };
  App.cambios.filtroCaso = el => { filtros[el.dataset.k] = el.value; repintarResultados(); };
  App.cambios.filtroCerrados = el => { filtros.cerrados = el.checked; repintarResultados(); };
  App.cambios.filtroTaller = el => { filtros.enTaller = el.checked; repintarResultados(); };
  App.acciones.modoCasos = el => { filtros.modo = el.dataset.v; App.pintar(); };

  /* ---------- WhatsApp al cliente: mensaje prearmado con el número de caso y el estado que ve el cliente ---------- */
  const wa = { caso: '', contacto: '', texto: '' };
  const enlaceWa = () => U.waLink(S.contacto(wa.contacto).telefono, wa.texto);
  const cuerpoWhatsApp = () => {
    const c = S.caso(wa.caso);
    return `<div class="apilado">
      <label class="campo"><span>Para</span><select data-cambio="waContacto">${UI.select(S.contactosDe(c.clienteId).map(x => [x.id, `${x.nombre} · ${x.puesto} · ${x.telefono}`]), wa.contacto)}</select></label>
      <label class="campo"><span>Mensaje: número de caso y estado que ve el cliente</span><textarea id="wa-texto" rows="9" data-entrada="waTexto">${esc(wa.texto)}</textarea></label>
      <p class="ayuda">Se abre WhatsApp con el mensaje listo para mandar. Queda registrado en el caso y en Comunicaciones.</p>
      <p class="error" data-error role="alert"></p>
      <div class="fin"><button type="button" class="btn" data-accion="waCopiar">${icono('copiar')}Copiar mensaje</button><a id="wa-abrir" class="btn btn-wa btn-p" href="${esc(enlaceWa())}" target="_blank" rel="noopener" data-accion="waAbrir">${icono('whatsapp')}Abrir WhatsApp</a></div></div>`;
  };
  App.acciones.whatsapp = el => {
    const c = S.caso(el.dataset.caso);
    Object.assign(wa, { caso: c.id, contacto: c.contactoId, texto: S.textoWhatsApp(c, c.contactoId) });
    UI.modal({ titulo: `WhatsApp al cliente · ${c.numero}`, ancho: 'ancho', cuerpo: cuerpoWhatsApp });
  };
  App.cambios.waContacto = el => { wa.contacto = el.value; wa.texto = S.textoWhatsApp(S.caso(wa.caso), el.value); UI.refrescarModal(); };
  App.entradas.waTexto = el => { wa.texto = el.value; $('#wa-abrir').href = enlaceWa(); };
  const registrarWa = async via => { const r = await S.registrarWhatsApp(wa.caso, { contactoId: wa.contacto, texto: wa.texto, via }, yo()); if (r.error) { UI.fallo($('#modal'), r.error); return false; } return true; };
  /* El enlace abre WhatsApp en el momento (si esperara, el navegador lo bloquearía) y a la vez queda registrado en el caso */
  App.acciones.waAbrir = async (el, e) => {
    const falta = !wa.texto.trim() ? 'El mensaje está vacío.' : U.digitos(S.contacto(wa.contacto).telefono).length < 8 ? 'Ese contacto no tiene un teléfono cargado.' : '';
    if (falta) { e.preventDefault(); UI.fallo($('#modal'), falta); return; }
    if (await registrarWa('abrir')) { UI.cerrarModal(); UI.toast('Abrimos WhatsApp con el mensaje. Quedó registrado en el caso.', { tono: 'ok' }); }
  };
  App.acciones.waCopiar = async () => {
    try { await navigator.clipboard.writeText(wa.texto); } catch { UI.fallo($('#modal'), 'No se pudo copiar: seleccioná el texto y copialo a mano.'); return; }
    if (await registrarWa('copiar')) { UI.cerrarModal(); UI.toast('Mensaje copiado: pegalo en WhatsApp. Quedó registrado en el caso.', { tono: 'ok' }); }
  };

  /* ---------- Grupo de WhatsApp con HanColor: según el horario de China ---------- */
  const cuerpoGrupo = c => {
    const ch = U.horaChina(), texto = S.textoGrupoFabrica(c), link = esc(U.waLink('', texto));
    return `<div class="apilado">${App.relojChina()}
      <pre class="msg-previa">${esc(texto)}</pre><p class="ayuda">Solo datos del equipo y del caso: nada del cliente ni de precios.</p>
      ${ch.enHorario ? '' : `<p class="alerta t-aviso">${icono('reloj')}<span>En China es fuera del horario laboral. La jornada empieza ${U.cuando(ch.abre)}, hora de Argentina.</span></p>`}
      <p class="error" data-error role="alert"></p>
      <div class="fin">${ch.enHorario
        ? `<button type="button" class="btn" data-accion="grupoCopiar" data-caso="${c.id}">${icono('copiar')}Copiar</button><a class="btn btn-wa btn-p" href="${link}" target="_blank" rel="noopener" data-accion="grupoAhora" data-caso="${c.id}">${icono('whatsapp')}Abrir WhatsApp y elegir el grupo</a>`
        : `<a class="btn" href="${link}" target="_blank" rel="noopener" data-accion="grupoAhora" data-caso="${c.id}">Enviar igual</a><button type="button" class="btn btn-p" data-accion="grupoProgramar" data-caso="${c.id}">${icono('reloj')}Recordármelo cuando abra China</button>`}</div></div>`;
  };
  App.acciones.grupoFab = el => { const c = S.caso(el.dataset.caso); UI.modal({ titulo: `Aviso al grupo de HanColor · ${c.numero}`, ancho: 'ancho', cuerpo: () => cuerpoGrupo(c) }); };
  const resultadoGrupo = async (pedido, texto) => { const r = await pedido; if (r.error) { UI.fallo($('#modal'), r.error); return; } UI.cerrarModal(); UI.toast(texto, { tono: 'ok' }); };
  App.acciones.grupoAhora = el => resultadoGrupo(S.avisoGrupo(el.dataset.caso, yo(), {}), 'Aviso al grupo de HanColor registrado.');
  App.acciones.grupoProgramar = el => resultadoGrupo(S.avisoGrupo(el.dataset.caso, yo(), { programar: true }), 'Te lo recordamos cuando empiece la jornada en China.');
  App.acciones.grupoCopiar = async el => {
    try { await navigator.clipboard.writeText(S.textoGrupoFabrica(S.caso(el.dataset.caso))); } catch { UI.fallo($('#modal'), 'No se pudo copiar: seleccioná el texto y copialo a mano.'); return; }
    return resultadoGrupo(S.avisoGrupo(el.dataset.caso, yo(), {}), 'Mensaje copiado: pegalo en el grupo de HanColor.');
  };
  App.acciones.enviarProgramado = async el => { const r = await S.enviarProgramado(el.dataset.id, yo()); UI.toast(r.error || 'Aviso al grupo de HanColor enviado.', { tono: r.error ? '' : 'ok' }); };
  App.acciones.recordarMail = async el => { const r = await S.recordarPorMail(el.dataset.caso, yo()); if (r.error) UI.toast(r.error); };
  App.acciones.posponer = async el => { const r = await S.posponer(el.dataset.caso, 24, yo()); UI.toast(r.error || 'Recordatorio pospuesto hasta mañana'); };

  /* ---------- Detalle de caso ---------- */
  const pestana = {};
  const turnoCampos = (c, conTecnicoObligatorio) => {
    const sinEquipo = !c.equipoId && c.tipo === 'visita', equipos = S.equiposDe(c.clienteId);
    const tecnicos = S.tecnicos().sort((a, b) => Number(b.coordinadorId === c.coordinadorId) - Number(a.coordinadorId === c.coordinadorId));
    return `${sinEquipo ? `<label class="campo"><span>Equipo (el cliente no lo indicó)</span><select name="equipoId"><option value="">Elegí el equipo</option>${UI.select(equipos.map(e => [e.id, `${e.modelo} · ${e.direccion}, ${e.localidad}`]), '')}</select></label>` : ''}
    <label class="campo"><span>${conTecnicoObligatorio ? 'Técnico' : 'Técnico (opcional)'}</span><select name="tecnico">${UI.select([['', conTecnicoObligatorio ? 'Elegí un técnico' : 'Sin técnico asignado'], ...tecnicos.map(t => [t.id, `${t.nombre} · ${t.zona}`])], c.tecnicoId)}</select></label>
    <label class="campo"><span>Fecha y hora</span><input type="datetime-local" name="turno" value="${esc(c.turno.slice(0, 16))}"></label>`;
  };
  const formEnvio = (c, boton) => `<form data-form="despachoCoord" data-caso="${c.id}" class="apilado">
      <label class="campo"><span>${c.tipo === 'insumos' ? 'Guía o remito' : 'Número de guía'}</span><input name="guia" data-borrador="env:${c.id}:g" placeholder="Ej.: GT-558812"></label>
      <label class="campo"><span>Transportista</span><input name="transportista" data-borrador="env:${c.id}:t" placeholder="Ej.: expreso, cadete, retiro en local"></label>
      <label class="campo"><span>Llegada estimada (opcional)</span><input type="date" name="eta" data-borrador="env:${c.id}:e"></label>
      <p class="error" data-error role="alert"></p><button class="btn btn-p btn-block">${boton}</button></form>`;
  const boton = (accion, c, texto, principal, extra = '') => `<button type="button" class="btn btn-block${principal ? ' btn-p' : ''}" data-accion="${accion}" data-caso="${c.id}" ${extra}>${texto}</button>`;
  const horarioCliente = c => (c.contactoHorario ? `${c.contactoHorario.franjas.map(f => S.FRANJAS[f]).join(' · ')}${c.contactoHorario.nota ? ` · ${esc(c.contactoHorario.nota)}` : ''}` : '');
  const accionesFabrica = c => `<div class="dos-botones"><button type="button" class="btn" data-accion="recordarMail" data-caso="${c.id}">Recordar por mail</button><button type="button" class="btn btn-wa" data-accion="grupoFab" data-caso="${c.id}">${icono('whatsapp')}Grupo HanColor</button></div>`;

  /* Cambiar el técnico a cargo en cualquier momento del servicio: queda en el historial quién estaba y quién lo toma */
  const reasignarHTML = c => (S.REASIGNABLE[c.tipo] && S.REASIGNABLE[c.tipo].includes(c.estado) && c.tipo !== 'taller' ? `<form data-form="reasignar" data-caso="${c.id}" class="en-fila"><label class="campo crece"><span>Técnico a cargo</span><select name="tecnico">${UI.select(S.tecnicos().map(t => [t.id, t.nombre]), c.tecnicoId)}</select></label><button class="btn">Reasignar</button><p class="error" data-error role="alert"></p></form>` : '');
  App.formularios.reasignar = f => UI.resolver(f, S.reasignarTecnico(f.dataset.caso, UI.datos(f).tecnico, yo()), { toast: 'Técnico reasignado: ya lo ve en su portal' });
  const cierreTecnico = c => { const o = c.observaciones[c.observaciones.length - 1]; return `<p class="alerta t-ok">${icono('ok')}<span><b>Cierre técnico${o ? ` de ${esc(o.quien)}` : ''}.</b> Revisá lo que cargó y las fotos; después escribí la devolución para el cliente y archivá el servicio.</span></p>`; };

  function proximoPaso(c) {
    const nota = t => `<p class="ayuda">${t}</p>`;
    const cerrarBtn = principal => boton('modalCerrar', c, 'Cerrar el caso', principal);
    if (!S.abierto(c)) return nota(`Cerrado el ${fechaHora(c.cerrado)}.`) + `<p><b>Resolución:</b> ${esc(c.resolucion)}</p>`;
    if (c.tipo === 'taller') return App.cierreTecnicoTaller(c) + App.tallerPaso(c) + (c.estado === 'ingresado' ? `<button type="button" class="btn-link" data-accion="modalCerrar" data-caso="${c.id}">Se cargó por error: anular el ingreso…</button>` : '');
    const k = c.tipo + ':' + c.estado;
    const derivarBtn = p => boton('modalDerivar', c, 'Derivar a HanColor', p);
    const cargoBtn = boton('modalCargo', c, 'Despachar con cargo (sin garantía)');
    const mapa = {
      'repuesto:nuevo': () => derivarBtn(true) + boton('avanzar', c, 'Marcar en revisión', false, 'data-estado="revision"') + cargoBtn,
      'repuesto:revision': () => derivarBtn(true) + cargoBtn,
      'repuesto:fabrica': () => nota(`Esperando la respuesta de HanColor desde ${U.hace(c.fabrica.derivado)}.${c.ultimoRecordatorio ? ` Último recordatorio: ${U.hace(c.ultimoRecordatorio)}.` : ''}`) + accionesFabrica(c),
      'repuesto:aprobado': () => nota('HanColor aprobó. Falta que despache la pieza y cargue la guía aérea.') + accionesFabrica(c),
      'repuesto:rechazado': () => nota('HanColor rechazó la garantía. Hablá con el cliente y definí cómo sigue.') + `<button type="button" class="btn btn-block btn-wa" data-accion="whatsapp" data-caso="${c.id}">${icono('whatsapp')}Escribirle al cliente</button>` + cargoBtn + cerrarBtn(true),
      'repuesto:despachado': () => nota('Cuando la pieza llegue, registralo acá.') + boton('llegada', c, 'Registrar llegada de la pieza', true),
      'repuesto:recibido': () => cerrarBtn(true),
      'remoto:nuevo': () => `<form data-form="agendar" data-caso="${c.id}" class="apilado">${nota(`El cliente no elige horario: lo asigna Coordinación.${c.contactoHorario ? ` <b>Prefiere:</b> ${horarioCliente(c)}.` : ''}`)}${turnoCampos(c, false)}<p class="error" data-error role="alert"></p><button class="btn btn-p btn-block">Asignar horario</button></form>`,
      'remoto:agendado': () => nota(`Turno: <b>${fechaHora(c.turno)}</b>${c.tecnicoId ? ' con ' + esc(S.nombreTecnico(c.tecnicoId)) : ''}.`) + boton('avanzar', c, 'Marcar como realizado', true, 'data-estado="realizado"') + boton('modalTurno', c, 'Cambiar el horario') + reasignarHTML(c),
      'remoto:realizado': () => cierreTecnico(c) + boton('modalCerrar', c, 'Escribir la devolución y archivar', true),
      'visita:nuevo': () => `<form data-form="asignar" data-caso="${c.id}" class="apilado">${turnoCampos(c, true)}<p class="error" data-error role="alert"></p><button class="btn btn-p btn-block">Asignar visita</button></form>`,
      'visita:asignada': () => nota(`<b>${esc(S.nombreTecnico(c.tecnicoId))}</b> va el <b>${fechaHora(c.turno)}</b>.`) + boton('modalTurno', c, 'Cambiar técnico o fecha') + reasignarHTML(c),
      'visita:en_sitio': () => nota(`${esc(S.nombreTecnico(c.tecnicoId))} está en sitio. Cuando cierre el caso, te llega para hacer la devolución.`) + reasignarHTML(c),
      'visita:informada': () => cierreTecnico(c) + boton('modalCerrar', c, 'Escribir la devolución y archivar', true),
      'insumos:nuevo': () => boton('avanzar', c, 'Preparar pedido', true, 'data-estado="preparacion"'),
      'insumos:preparacion': () => formEnvio(c, 'Despachar pedido'),
      'insumos:despachado': () => boton('llegada', c, 'Registrar entrega', true),
      'insumos:entregado': () => cerrarBtn(true),
    };
    const sinCerrar = ['repuesto:rechazado', 'repuesto:recibido', 'remoto:realizado', 'visita:informada', 'insumos:entregado'].includes(k);
    return mapa[k]() + (sinCerrar ? '' : `<button type="button" class="btn-link" data-accion="modalCerrar" data-caso="${c.id}">Cerrar sin completar…</button>`);
  }

  function conversacion(c) {
    const canales = [['cliente', 'Con el cliente'], ['interno', 'Notas internas'], ...(c.fabrica ? [['fabrica', 'Con HanColor']] : [])];
    const actual = canales.some(x => x[0] === pestana[c.id]) ? pestana[c.id] : 'cliente';
    const msgs = c.mensajes.filter(m => m.canal === actual);
    const ayuda = { cliente: 'El cliente lo ve en su portal. Para avisarle, usá WhatsApp.', interno: 'Solo lo ve el equipo de Ricser.', fabrica: 'Lo lee HanColor y le llega por mail: no incluyas datos del cliente ni precios.' }[actual];
    return `<div class="pestanas" role="tablist">${canales.map(([k, t]) => `<button type="button" role="tab" aria-selected="${k === actual}" data-accion="pestana" data-caso="${c.id}" data-v="${k}">${t} <span class="mono">${c.mensajes.filter(m => m.canal === k).length}</span></button>`).join('')}</div>
      <div class="canal canal-${actual}">${UI.hilo(msgs, { propio: 'Coordinación' })}
      <form data-form="mensajeCoord" data-caso="${c.id}" data-canal="${actual}" class="redactar">
        <label class="campo"><span>${actual === 'interno' ? 'Nueva nota interna' : 'Nuevo mensaje'}</span><textarea name="texto" rows="2" data-borrador="msg:${c.id}:${actual}"></textarea></label>
        <div class="redactar-f"><small>${actual === 'interno' ? icono('candado') : ''}${ayuda}</small><span class="acciones">${actual === 'cliente' ? botonWa(c, 'WhatsApp') : ''}<button class="btn btn-p">${actual === 'interno' ? 'Guardar nota' : 'Enviar'}</button></span></div>
        <p class="error" data-error role="alert"></p>
      </form></div>`;
  }
  App.acciones.pestana = el => { pestana[el.dataset.caso] = el.dataset.v; App.pintar(); };
  App.formularios.mensajeCoord = f => {
    const { caso, canal } = f.dataset;
    return UI.resolver(f, S.mensaje(caso, canal, UI.datos(f).texto, yo()), { limpiar: `msg:${caso}:${canal}`, toast: canal === 'interno' ? 'Nota guardada' : 'Mensaje enviado' });
  };

  const extraAdjunto = c => a => {
    const partes = [];
    if (a.cliente) partes.push(chip('Lo ve el cliente', 'info')); else partes.push(`<button type="button" class="btn-link" data-accion="compartir" data-caso="${c.id}" data-id="${a.id}" data-con="cliente">Compartir con el cliente</button>`);
    if (c.fabrica && a.tipo !== 'pdf') partes.push(a.fabrica ? chip('Lo ve HanColor', 'aviso') : `<button type="button" class="btn-link" data-accion="compartir" data-caso="${c.id}" data-id="${a.id}" data-con="fabrica">Compartir con HanColor</button>`);
    return `<span class="adj-x">${partes.join('')}</span>`;
  };

  const historialCaso = c => `<ol class="registro">${S.auditoria(a => a.casoId === c.id).map(a => `<li><time class="mono">${fechaHoraSeg(a.fecha)}</time><p><b>${esc(a.quien)}</b> <span>${esc(a.rol)}</span> · ${esc(a.accion)}</p><small>${esc(a.detalle)}</small></li>`).join('')}</ol>`;

  const panelEnvio = c => (c.envio ? kv([
    ['N° de pedido', `<span class="mono">${esc(c.envio.pedido)}</span>`],
    [c.envio.origen === 'HanColor' ? 'Guía aérea' : 'Guía o remito', c.envio.guia ? `<span class="mono">${esc(c.envio.guia)}</span>` : 'Todavía sin despachar'],
    ['Transportista', esc(c.envio.transportista)], ['Sale de', esc(c.envio.origen)],
    ['Despachado', c.envio.despachado && fechaHora(c.envio.despachado)], ['Llegada estimada', c.envio.eta && fecha(c.envio.eta)], ['Recibido', c.envio.recibido && fechaHora(c.envio.recibido)],
  ]) : '');

  function casoDetalle(numero) {
    const c = S.caso(numero);
    if (!c) return cabecera('Caso no encontrado', 'Revisá el número: puede estar mal escrito.') + `<a class="btn" href="${BASE}/casos">Volver a los casos</a>`;
    const p = S.contacto(c.contactoId), e = c.equipoId ? S.equipo(c.equipoId) : null;
    const pasos = S.flujo(c).map(k => S.ESTADOS[c.tipo][k][0]);
    const enlazados = S.db.casos.filter(x => x.origenId === c.id || x.id === c.origenId);
    const razones = S.razonesDe(c.clienteId), factura = S.razonDeCaso(c);
    const garantiaHC = c.fabrica ? `<p>${c.fabrica.resolucion === 'pendiente' ? chip('Sin respuesta', 'aviso') : chip(c.fabrica.resolucion === 'aprobada' ? 'Aprobada' : 'Rechazada', c.fabrica.resolucion === 'aprobada' ? 'ok' : 'peligro')}</p>
      ${c.fabrica.respuesta ? `<blockquote>${esc(c.fabrica.respuesta)}<small>HanColor · ${fechaHora(c.fabrica.respondido)}</small></blockquote>` : ''}
      ${App.relojChina()}
      <form data-form="reclamo" data-caso="${c.id}" class="en-fila"><label class="campo crece"><span>N° de caso de garantía de HanColor</span><input name="reclamo" value="${esc(c.fabrica.reclamo)}" placeholder="El que te pasa HanColor" autocomplete="off"></label><button class="btn">Guardar</button><p class="error" data-error role="alert"></p></form>
      ${c.fabrica.reclamo ? `<button type="button" class="btn btn-block btn-wa" data-accion="whatsapp" data-caso="${c.id}">${icono('whatsapp')}Avisarle al cliente el número</button>` : ''}
      <button type="button" class="btn btn-block" data-accion="modalVistaFabrica" data-caso="${c.id}">${icono('candado')}Ver qué ve HanColor</button>` : '';
    const margen = c.costos.precio - c.costos.costo;
    const cobros = S.cobrosCaso(c.id);
    return `<a class="volver" href="${BASE}/casos">${icono('volver')}Casos</a>` +
      cabecera(`<span class="mono">${c.numero}</span>`, `${esc(S.TIPOS[c.tipo].nombre)} · ${esc(S.titulo(c))} · ${App.estrella(c.clienteId)}${linkCliente(c.clienteId)}`,
        `${estado(c)}<label class="campo en-linea"><span>Urgencia</span><select data-cambio="prioridad" data-caso="${c.id}"${S.abierto(c) ? '' : ' disabled'}>${UI.select(Object.entries(S.PRIORIDADES), c.prioridad)}</select></label>
         <button type="button" class="btn btn-wa${c.avisoCliente ? ' btn-p' : ''}" data-accion="whatsapp" data-caso="${c.id}">${icono('whatsapp')}${c.avisoCliente ? 'Avisar la novedad' : 'WhatsApp al cliente'}</button>`) +
      (c.avisoCliente ? `<p class="alerta t-aviso">${icono('whatsapp')}<span>El cliente todavía no sabe que su pedido pasó a <b>${esc(c.avisoCliente.motivo)}</b> (${U.hace(c.avisoCliente.desde)}). Avisale por WhatsApp.</span></p>` : '') +
      (c.estado === 'cerrado' && !S.completado(c) ? UI.pasos(['Recibido', 'Cerrado sin completar'], 1) : c.estado === 'rechazado' ? UI.pasos(pasos, pasos.indexOf('Rechazada por HanColor'), true) : UI.pasos(pasos, Math.max(0, S.flujo(c).indexOf(c.estado)))) +
      `<div class="detalle">
        <div class="d-lado">
          ${seccion('Próximo paso', `<div class="apilado">${proximoPaso(c)}</div>`)}
          ${e ? seccion('Equipo', `${App.miniatura(e, 'foto-eq')}<p><b>${esc(e.modelo)}</b><br><span class="mono">${esc(e.serie)} · ${esc(e.lote)}</span></p><p class="chips">${garantiaChip(e)}${operacionChip(e)}</p>${kv([['Dirección', `${esc(e.direccion)}, ${esc(e.localidad)}`], ['En sitio', e.contactoId ? esc(S.contacto(e.contactoId).nombre) : '']])}`, `<a class="btn-link" href="${BASE}/equipos/${e.id}">Ficha interna</a>`)
            : seccion('Equipo', `<p class="alerta t-aviso">${icono('equipo')}<span>El cliente no indicó el equipo: elegilo al asignar la visita.</span></p>`)}
          ${c.fabrica ? seccion('Garantía HanColor', garantiaHC) : ''}
          ${c.envio ? seccion('Envío', panelEnvio(c)) : ''}
          ${seccion('Facturación y costos', `${razones.length > 1 ? `<label class="campo"><span>Facturar a</span><select data-cambio="facturaCaso" data-caso="${c.id}">${UI.select(razones.map(r => [r.id, `${r.nombre}${r.principal ? ' (principal)' : ''}`]), factura && factura.id)}</select></label>` : kv([['Factura a', esc(factura ? factura.nombre : '—')]])}
            <form data-form="costos" data-caso="${c.id}" class="costos">
              <label class="campo"><span>Costo (USD)</span><input type="number" min="0" name="costo" value="${c.costos.costo}"></label>
              <label class="campo"><span>Precio al cliente (USD)</span><input type="number" min="0" name="precio" value="${c.costos.precio}"></label>
              <p class="margen">Margen <b class="mono">${usd(margen)}</b></p><button class="btn btn-sm">Guardar</button><p class="error" data-error role="alert"></p></form>
            ${cobros.length ? `<ul class="lista">${cobros.map(k => `<li><div><b>${esc(k.concepto)}</b><small>${fecha(k.fecha)} · ${esc(k.estado)} · ${esc((S.razon(k.razonId) || {}).nombre || '')}</small></div><span class="mono">${usd(k.monto)}</span></li>`).join('')}</ul>` : ''}
            ${e ? `<button type="button" class="btn-link" data-accion="modalCobro" data-caso="${c.id}">Registrar un cobro</button>` : ''}`, `<span class="solo">${icono('candado')}Solo Ricser</span>`)}
        </div>
        <div class="d-main">
          ${c.taller ? App.tallerFicha(c) + App.tallerSecciones(c) : ''}
          ${c.envio && c.envio.guia && S.abierto(c) ? Recorrido.panel(recorrido(c)) : ''}
          ${seccion('Pedido', kv([
            ['Pidió', `${esc(p.nombre)} · <a href="tel:${U.digitos(p.telefono)}">${esc(p.telefono)}</a>`],
            ['Cargado', `${fechaHora(c.creado)} · ${esc(c.creadoPor)}`],
            ['Entró por', { portal: 'Portal del cliente', telefono: 'Teléfono (Coordinación)', tecnico: 'Técnico en campo', taller: 'Taller' }[c.canal] + (c.fueraDeHorario ? ' · ' + chip('Fuera de horario', 'aviso') : '')],
            ['Coordina', esc(S.nombreTecnico(c.coordinadorId) || '—')],
            c.pieza && ['Pieza', esc(c.pieza)], c.subtipo && ['Tipo de soporte', esc(c.subtipo)], c.estadoEquipo && ['Estado informado', esc(S.ESTADO_EQUIPO[c.estadoEquipo].nombre)],
            c.contactoHorario && ['Horarios para contactarlo', horarioCliente(c)],
          ]) + (c.descripcion ? `<p class="descripcion">${esc(c.descripcion)}</p>` : '') +
            (c.items.length ? tabla(['Insumo', 'Cantidad', 'Unidad'], c.items.map(i => ({ celdas: [esc(i.descripcion), `<span class="mono">${i.cantidad}</span>`, esc(i.unidad)] })), { apilar: false }) : '') +
            (enlazados.length ? `<p class="ayuda">Casos relacionados: ${enlazados.map(linkCaso).join(' · ')}</p>` : ''))}
          ${c.observaciones.length ? seccion(c.tipo === 'taller' ? 'Notas del técnico' : 'Observaciones de campo', `<ul class="lista">${c.observaciones.map(o => `<li><div><b>${esc(o.quien)} · ${fechaHora(o.fecha)}</b><small>${esc(o.texto)}</small></div></li>`).join('')}</ul>`) : ''}
          ${registroGrafico(c)}
          ${seccion('Conversación', conversacion(c))}
          ${seccion('Archivos', UI.adjuntos(c.adjuntos, { extra: extraAdjunto(c) }) + `<form data-form="subirCoord" data-caso="${c.id}" class="subir">${UI.selector('sub_' + c.id)}<p class="error" data-error role="alert"></p><button class="btn btn-sm">Guardar en el caso</button></form>`)}
          ${seccion('Historial del caso', historialCaso(c), `<span class="solo">${icono('candado')}No se puede borrar</span>`)}
        </div>
      </div>`;
  }

  App.formularios.reclamo = f => UI.resolver(f, S.cargarReclamo(f.dataset.caso, UI.datos(f).reclamo, yo()), { toast: 'Número guardado: avisale al cliente por WhatsApp' });
  /* Registro gráfico del técnico: cómo encontró el equipo y cómo lo dejó */
  const registroGrafico = c => {
    const de = etapa => c.adjuntos.filter(a => a.etapa === etapa);
    if (!de('antes').length && !de('despues').length) return '';
    return seccion('Registro gráfico', `<div class="grilla registro-grafico">${Object.entries(S.ETAPAS).map(([k, t]) => `<div><h3>${t}</h3>${de(k).length ? UI.adjuntos(de(k)) : '<p class="nada">Sin fotos.</p>'}</div>`).join('')}</div>`, `<span class="solo">${icono('candado')}Solo Ricser</span>`);
  };

  App.cambios.prioridad = async el => { const r = await S.cambiarPrioridad(el.dataset.caso, el.value, yo()); UI.toast(r.error || 'Urgencia actualizada'); };
  App.cambios.facturaCaso = async el => { const r = await S.facturarCaso(el.dataset.caso, el.value, yo()); UI.toast(r.error || 'Facturación actualizada'); };
  App.acciones.avanzar = async el => { const r = await S.avanzar(el.dataset.caso, el.dataset.estado, yo()); UI.toast(r.error || 'Estado actualizado'); };
  App.acciones.llegada = async el => { const r = await S.registrarLlegada(el.dataset.caso, yo()); UI.toast(r.error || 'Llegada registrada'); };
  App.acciones.compartir = async el => { const r = await S.compartir(el.dataset.caso, el.dataset.id, el.dataset.con, yo()); UI.toast(r.error || (el.dataset.con === 'fabrica' ? 'Archivo compartido con HanColor' : 'Archivo compartido con el cliente')); };
  App.formularios.agendar = f => { const d = UI.datos(f); return UI.resolver(f, S.agendarRemoto(f.dataset.caso, d.turno, d.tecnico, yo()), { toast: 'Horario asignado. Avisale al cliente por WhatsApp.', cerrar: true }); };
  App.formularios.asignar = f => { const d = UI.datos(f); return UI.resolver(f, S.asignarVisita(f.dataset.caso, d.tecnico, d.turno, yo(), d.equipoId), { toast: 'Visita asignada. Avisale al cliente por WhatsApp.', cerrar: true }); };
  App.formularios.despachoCoord = f => { return UI.resolver(f, S.despachar(f.dataset.caso, UI.datos(f), yo()), { toast: 'Despacho registrado', cerrar: true, limpiar: 'env:' + f.dataset.caso }); };
  App.formularios.costos = f => { const d = UI.datos(f); return UI.resolver(f, S.guardarCostos(f.dataset.caso, d.costo, d.precio, yo()), { toast: 'Costos guardados' }); };
  App.formularios.subirCoord = f => { const k = 'sub_' + f.dataset.caso; return UI.resolver(f, S.adjuntar(f.dataset.caso, App.archivos[k], yo()), { limpiar: k, toast: 'Archivos guardados en el caso' }); };

  App.acciones.modalTurno = el => {
    const c = S.caso(el.dataset.caso), visita = c.tipo === 'visita';
    UI.modal({ titulo: visita ? 'Cambiar técnico o fecha' : 'Cambiar el horario', cuerpo: () => `<form data-form="${visita ? 'asignar' : 'agendar'}" data-caso="${c.id}" class="apilado">${turnoCampos(c, visita)}<p class="error" data-error role="alert"></p><button class="btn btn-p">Guardar</button></form>` });
  };
  App.acciones.modalCargo = el => {
    const c = S.caso(el.dataset.caso);
    UI.modal({ titulo: `Despacho con cargo · ${c.numero}`, cuerpo: () => `<p class="ayuda">Ricser envía la pieza fuera de garantía. Cargá el precio en Facturación y costos.</p>${formEnvio(c, 'Registrar despacho')}` });
  };
  App.acciones.modalCerrar = el => {
    const c = S.caso(el.dataset.caso), servicio = c.tipo === 'visita' || c.tipo === 'remoto';
    const devolucion = servicio && ['informada', 'realizado'].includes(c.estado);
    UI.modal({ titulo: c.tipo === 'taller' ? `Anular el ingreso ${c.numero}` : devolucion ? `Devolución y archivo de ${c.numero}` : `Cerrar ${c.numero}`, cuerpo: () => `<form data-form="cerrarCaso" data-caso="${c.id}" class="apilado"><label class="campo"><span>${devolucion ? 'Devolución para el cliente (la lee en su portal)' : 'Cómo se resolvió (el cliente lo ve)'}</span><textarea name="resolucion" rows="3" data-borrador="cie:${c.id}" placeholder="Ej.: pieza instalada y probada"></textarea></label>
      ${servicio ? `<label class="check"><input type="checkbox" name="primeraVez" value="1" checked>Se resolvió en la primera intervención</label><p class="ayuda">Alimenta la efectividad del técnico en los informes de gestión.</p>` : ''}
      <p class="ayuda">El caso queda en el historial con todos sus mensajes y archivos.</p><p class="error" data-error role="alert"></p><button class="btn btn-p">${devolucion ? 'Archivar el servicio' : 'Cerrar el caso'}</button></form>` });
  };
  App.formularios.cerrarCaso = f => { const d = UI.datos(f); return UI.resolver(f, S.cerrar(f.dataset.caso, d.resolucion, yo(), { primeraVez: f.elements.primeraVez ? f.elements.primeraVez.checked : undefined }), { cerrar: true, limpiar: 'cie:' + f.dataset.caso, toast: 'Caso cerrado' }); };

  /* Derivación a HanColor: el aviso de privacidad se actualiza mientras se escribe */
  const avisoPrivacidad = (texto, clienteId) => {
    const h = S.revisarPrivacidad(texto, clienteId);
    return h.length ? `<p class="alerta t-peligro">${icono('candado')}<span><b>HanColor no puede ver esto:</b> ${h.map(x => `<mark>${esc(x.valor)}</mark>`).join(' ')}. Sacalo de la descripción.</span></p>` : `<p class="alerta t-ok">${icono('ok')}<span>No detectamos datos del cliente ni precios en el texto.</span></p>`;
  };
  App.acciones.modalDerivar = el => {
    const c = S.caso(el.dataset.caso), e = S.equipo(c.equipoId), k = 'der:' + c.id;
    const media = c.adjuntos.filter(a => a.tipo !== 'pdf');
    UI.modal({ titulo: `Derivar ${c.numero} a HanColor`, ancho: 'ancho', cuerpo: () => {
      const pieza = App.borradores[k + ':p'] ?? c.pieza, desc = App.borradores[k + ':d'] ?? c.descripcion;
      return `<form data-form="derivar" data-caso="${c.id}" class="apilado">
        ${S.garantiaVigente(e) ? '' : `<p class="alerta t-aviso">La garantía de este equipo venció el ${fecha(e.garantiaHasta)}. HanColor puede rechazar el reclamo.</p>`}
        ${kv([['Modelo', esc(e.modelo)], ['Serie', `<span class="mono">${esc(e.serie)}</span>`], ['Lote', `<span class="mono">${esc(e.lote)}</span>`]])}
        <label class="campo"><span>Pieza reportada</span><input name="pieza" list="piezas" value="${esc(pieza)}" data-borrador="${k}:p" data-entrada="privacidad" data-cliente="${c.clienteId}"></label>
        <datalist id="piezas">${S.PIEZAS.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
        <label class="campo"><span>Descripción técnica para la fábrica</span><textarea name="descripcion" rows="4" data-borrador="${k}:d" data-entrada="privacidad" data-cliente="${c.clienteId}">${esc(desc)}</textarea></label>
        <div id="privacidad">${avisoPrivacidad(pieza + '\n' + desc, c.clienteId)}</div>
        <fieldset class="evidencia"><legend>Evidencia a compartir</legend>${media.length ? media.map(a => `<label class="check"><input type="checkbox" name="adj" value="${a.id}" checked>${a.tipo === 'foto' ? `<img src="${esc(UI.src(a))}" alt="">` : icono('video')}<span>${esc(a.nombre)}</span></label>`).join('') : '<p class="nada">El caso no tiene fotos ni videos. Podés sumarlos después.</p>'}
          <p class="ayuda">La fábrica los ve renombrados (por ejemplo, ${c.numero}_evidencia-1.jpg). Revisá que las imágenes no muestren datos del cliente. Los PDF no se comparten.</p></fieldset>
        <p class="error" data-error role="alert"></p><button class="btn btn-p">Derivar y avisar a HanColor por mail</button></form>`;
    } });
  };
  App.entradas.privacidad = el => { const f = el.closest('form'); $('#privacidad', f).innerHTML = avisoPrivacidad(f.elements.pieza.value + '\n' + f.elements.descripcion.value, el.dataset.cliente); };
  App.formularios.derivar = f => {
    const adj = [...f.querySelectorAll('[name="adj"]:checked')].map(x => x.value);
    return UI.resolver(f, S.derivar(f.dataset.caso, Object.assign(UI.datos(f), { adjuntos: adj }), yo()), { cerrar: true, limpiar: 'der:' + f.dataset.caso, toast: 'Caso derivado a HanColor' });
  };

  App.acciones.modalVistaFabrica = el => {
    const c = S.caso(el.dataset.caso), v = S.vistaFabrica(c), control = S.verificarVistaFabrica(c);
    UI.modal({ titulo: `Lo que HanColor ve de ${c.numero}`, ancho: 'ancho', cuerpo: () => `
      <ul class="control">${control.map(x => `<li class="${x.ok ? 'ok' : 'mal'}">${icono(x.ok ? 'ok' : 'no')}<span>${x.nombre}: <b>${x.ok ? 'no están' : 'aparecen: ' + esc(x.valores.join(', '))}</b></span></li>`).join('')}</ul>
      <div class="espejo">${kv([['Número de caso', `<span class="mono">${v.numero}</span>`], ['Modelo', esc(v.modelo)], ['Serie', `<span class="mono">${esc(v.serie)}</span>`], ['Lote', `<span class="mono">${esc(v.lote)}</span>`], ['Pieza', esc(v.pieza)], ['Estado', esc(v.estadoTexto)]])}
        <p class="descripcion">${esc(v.descripcion)}</p>
        <h3>Evidencia</h3>${UI.adjuntos(v.adjuntos, { sinAutor: true, vacio: 'No se compartieron archivos.' })}
        <h3>Mensajes con la fábrica</h3>${UI.hilo(v.mensajes)}</div>
      <p class="ayuda">Quedan afuera: cliente, razón social, contactos, direcciones, descripción original, notas internas, conversación con el cliente, costos, cobros y nombres de archivo originales.</p>` });
  };

  App.acciones.modalCobro = el => {
    const c = S.caso(el.dataset.caso), razones = S.razonesDe(c.clienteId);
    UI.modal({ titulo: `Registrar cobro · ${c.numero}`, cuerpo: () => `<form data-form="cobro" data-caso="${c.id}" class="apilado">
      <label class="campo"><span>Concepto</span><input name="concepto" value="${esc(S.TIPOS[c.tipo].nombre + ': ' + S.titulo(c))}"></label>
      <label class="campo"><span>Importe (USD)</span><input type="number" min="1" name="monto" value="${c.costos.precio || ''}"></label>
      <label class="campo"><span>Razón social</span><select name="razonId">${UI.select(razones.map(r => [r.id, r.nombre]), (S.razonDeCaso(c) || {}).id)}</select></label>
      <label class="campo"><span>Estado</span><select name="estado">${UI.select([['Pendiente', 'Pendiente'], ['Cobrado', 'Cobrado']], 'Pendiente')}</select></label>
      <label class="campo"><span>Comprobante (opcional)</span><input name="comprobante" placeholder="Ej.: FC-A 0003-00015001"></label>
      <p class="ayuda">Queda como registro. El portal no emite la factura ni cobra.</p><p class="error" data-error role="alert"></p><button class="btn btn-p">Registrar</button></form>` });
  };
  App.formularios.cobro = f => { return UI.resolver(f, S.registrarCobro(f.dataset.caso, UI.datos(f), yo()), { cerrar: true, toast: 'Cobro registrado' }); };

  /* ---------- Clientes: mini CRM ---------- */
  const fc = { q: '', clasif: '', coord: '' };
  const listaClientes = () => {
    const q = U.clave(fc.q), qd = U.digitos(fc.q);
    const lista = S.db.clientes.filter(c => (!fc.clasif || c.clasificacion === fc.clasif) && (!fc.coord || c.coordinadorId === fc.coord) && (!q || U.clave(c.nombre).includes(q) || S.razonesDe(c.id).some(r => U.clave(r.nombre).includes(q) || (qd.length > 5 && U.digitos(r.cuit).includes(qd))) ||
      S.contactosDe(c.id).some(p => U.clave(p.nombre).includes(q) || (qd.length >= 4 && U.digitos(p.telefono).includes(qd)))))
      .sort((a, b) => Number(b.clasificacion === 'prioridad') - Number(a.clasificacion === 'prioridad') || a.nombre.localeCompare(b.nombre));
    return tabla(['Cliente', 'Clasificación', 'Coordina', 'Último contacto', 'Casos abiertos', 'Equipos', 'Facturación'], lista.map(c => {
      const ult = S.ultimoContacto(c.id), nr = S.razonesDe(c.id).length;
      return { href: `${BASE}/clientes/${c.id}`, celdas: [`<b>${linkCliente(c.id)}</b><small>${esc(c.localidad)}</small>`, c.clasificacion === 'prioridad' ? App.estrella(c.id) : '<span class="tenue">Normal</span>', esc(S.nombreTecnico(c.coordinadorId)),
        ult ? `${fecha(ult)}<small>${U.hace(ult)}</small>` : '—', `<span class="mono">${S.casosDe(c.id).filter(S.abierto).length}</span>`, `<span class="mono">${S.equiposDe(c.id).length}</span>`, nr > 1 ? chip(`Doble facturación (${nr})`, 'info') : '<span class="tenue">1 razón social</span>'] };
    }), { vacio: 'No encontramos clientes con esos filtros.' });
  };
  const clientes = () => cabecera('Clientes', 'Cartera de cada coordinador, clasificación y facturación.', `<button type="button" class="btn" data-accion="importar">Importar desde Nexa</button><button type="button" class="btn btn-p" data-accion="clienteNuevo">${icono('mas')}Nuevo cliente</button>`) +
    `<div class="filtros"><label class="campo crece"><span>Buscar</span><input type="search" id="q-clientes" value="${esc(fc.q)}" data-entrada="qClientes" placeholder="Nombre, razón social, CUIT, contacto o teléfono"></label>
      <label class="campo"><span>Clasificación</span><select data-cambio="filtroCli" data-k="clasif">${UI.select([['', 'Todas'], ['prioridad', 'Prioridad'], ['normal', 'Normal']], fc.clasif)}</select></label>
      <label class="campo"><span>Coordina</span><select data-cambio="filtroCli" data-k="coord">${UI.select([['', 'Todos'], ...S.coordinadores().map(u => [u.id, u.nombre])], fc.coord)}</select></label></div>
    <div id="res-clientes">${listaClientes()}</div>`;
  App.entradas.qClientes = el => { fc.q = el.value; $('#res-clientes').innerHTML = listaClientes(); };
  App.cambios.filtroCli = el => { fc[el.dataset.k] = el.value; $('#res-clientes').innerHTML = listaClientes(); };

  function clienteDetalle(id) {
    const c = S.cliente(id);
    if (!c) return cabecera('Cliente no encontrado', '');
    const equipos = S.equiposDe(id), razones = S.razonesDe(id), casosCl = S.casosDe(id).sort((a, b) => Number(!S.abierto(a)) - Number(!S.abierto(b)) || b.creado.localeCompare(a.creado));
    const cobros = equipos.flatMap(e => S.cobrosEquipo(e.id)).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const alta = (accion, texto) => `<button type="button" class="btn btn-sm" data-accion="${accion}" data-cliente="${id}">${icono('mas')}${texto}</button>`;
    const ult = S.ultimoContacto(id), hace90 = U.iso(new Date(Date.now() - 90 * 864e5));
    const interacciones = S.auditoria(a => a.clienteId === id).slice(0, 10);
    const dato = (n, t) => `<div class="dato"><b class="mono">${n}</b><span>${t}</span></div>`;
    return `<a class="volver" href="${BASE}/clientes">${icono('volver')}Clientes</a>` +
      cabecera(`${esc(c.nombre)}`, `${App.estrella(id)}${esc(c.localidad)} · cliente desde ${fecha(c.desde)}`, `<button type="button" class="btn btn-p" data-accion="nuevoCaso" data-cliente="${id}">${icono('mas')}Nuevo caso</button>`) +
      `<section class="bloque crm"><div class="crm-f">
          <div class="campo"><span>Clasificación</span><div class="seg" role="group" aria-label="Clasificación del cliente">${Object.entries(S.CLASIFICACION).map(([v, t]) => `<button type="button" data-accion="clasificar" data-cliente="${id}" data-v="${v}" aria-pressed="${c.clasificacion === v}">${v === 'prioridad' ? icono('estrella') : ''}${t}</button>`).join('')}</div></div>
          <label class="campo"><span>Coordina</span><select data-cambio="coordCliente" data-cliente="${id}">${UI.select(S.coordinadores().map(u => [u.id, u.nombre]), c.coordinadorId)}</select></label>
          <p class="ayuda">${c.clasificacion === 'prioridad' ? 'Cuando escribe o pide algo, aparece primero en la bandeja y en la cola fuera de horario.' : 'Pasalo a prioridad para que sus pedidos y mensajes queden arriba.'}</p></div>
        <div class="datos">${dato(S.casosDe(id).filter(S.abierto).length, 'casos abiertos')}${dato(S.casosDe(id).filter(x => x.creado >= hace90).length, 'casos en 90 días')}${dato(equipos.length, 'equipos')}<div class="dato"><b>${ult ? U.hace(ult) : '—'}</b><span>último contacto</span></div></div></section>` +
      (c.nota ? `<p class="alerta t-info"><span><b>Nota interna:</b> ${esc(c.nota)}</span></p>` : '') +
      seccion('Facturación', `<p class="ayuda">Una sola cuenta con ${razones.length > 1 ? 'varias razones sociales' : 'su razón social'}: la principal se usa por defecto y cada equipo o caso puede facturarse a otra, sin duplicar el cliente.</p>` +
        tabla(['Razón social', 'CUIT', 'Condición de IVA', 'Equipos que factura', ''], razones.map(r => ({ celdas: [`<b>${esc(r.nombre)}</b>${r.principal ? ' ' + chip('Principal', 'info') : ''}<small>${esc(r.domicilio) || '—'}</small>`, `<span class="mono">${esc(r.cuit)}</span>`, esc(r.iva),
          `<span class="mono">${equipos.filter(e => e.razonId === r.id).length}</span>`, r.principal ? '' : `<button type="button" class="btn btn-sm" data-accion="hacerPrincipal" data-id="${r.id}">Hacer principal</button>`] })), { vacio: 'Sin razones sociales.' }), alta('razonNueva', 'Razón social')) +
      seccion('Contactos y usuarios', tabla(['Nombre', 'Rol', 'Teléfono', 'Mail', 'Portal', ''], S.contactosDe(id).map(p => ({ celdas: [`<b>${esc(p.nombre)}</b>`, esc(p.puesto), `<a class="mono" href="tel:${U.digitos(p.telefono)}">${esc(p.telefono)}</a>`, esc(p.mail) || '—', S.conAcceso(p) ? chip('Con acceso', 'ok') : chip('Sin acceso'),
        `<a class="btn btn-sm btn-wa" href="${esc(U.waLink(p.telefono, ''))}" target="_blank" rel="noopener" aria-label="WhatsApp a ${esc(p.nombre)}">${icono('whatsapp')}</a>`] }))), alta('contactoNuevo', 'Contacto')) +
      seccion('Equipos', tabla(['Equipo', 'Serie', 'Dirección de instalación', 'Factura a', 'Garantía', 'Estado'], equipos.map(e => ({ href: `${BASE}/equipos/${e.id}`, celdas: [
        conFoto(e, `<a href="${BASE}/equipos/${e.id}"><b>${esc(e.modelo)}</b></a>`), `<span class="mono">${esc(e.serie)}</span>`, `${esc(e.direccion)}<small>${esc(e.localidad)}</small>`,
        razones.length > 1 ? `<select class="sel-mini" data-cambio="facturaEquipo" data-id="${e.id}" aria-label="Factura a, ${esc(e.modelo)}">${UI.select(razones.map(r => [r.id, r.nombre]), e.razonId)}</select>` : esc((S.razon(e.razonId) || {}).nombre || '—'), garantiaChip(e), operacionChip(e)] })), { vacio: 'Sin equipos cargados.' }), alta('equipoNuevo', 'Equipo')) +
      seccion('Casos', tablaCasos(casosCl, { sinCliente: true })) +
      seccion('Interacciones recientes', interacciones.length ? `<ol class="registro">${interacciones.map(a => `<li><time class="mono">${fechaHora(a.fecha)}</time><p><b>${esc(a.quien)}</b> <span>${esc(a.rol)}</span> · ${esc(a.accion)}${a.casoId ? ` · <a class="mono" href="${BASE}/casos/${a.casoId}">${a.casoId}</a>` : ''}</p><small>${esc(a.detalle)}</small></li>`).join('')}</ol>` : vacio('Sin interacciones.')) +
      seccion('Cobros y servicios facturados', tabla(['Fecha', 'Concepto', 'Razón social', 'Comprobante', 'Estado', 'Importe'], cobros.map(k => ({ celdas: [fecha(k.fecha), esc(k.concepto), esc((S.razon(k.razonId) || {}).nombre || '—'), `<span class="mono">${esc(k.comprobante) || '—'}</span>`, chip(k.estado, k.estado === 'Cobrado' ? 'ok' : 'aviso'), `<span class="mono">${usd(k.monto)}</span>`] })), { vacio: 'Sin cobros registrados.' }), `<span class="solo">${icono('candado')}Solo Ricser</span>`);
  }
  App.acciones.clasificar = async el => { const r = await S.clasificar(el.dataset.cliente, el.dataset.v, yo()); UI.toast(r.error || el.dataset.v === 'prioridad' ? 'Cliente marcado como prioridad' : 'Cliente marcado como normal'); };
  App.cambios.coordCliente = async el => { const r = await S.asignarCoordinador(el.dataset.cliente, el.value, yo()); UI.toast(r.error || `Ahora lo coordina ${S.nombreTecnico(el.value)}`); };
  App.acciones.hacerPrincipal = async el => { const r = await S.hacerPrincipal(el.dataset.id, yo()); UI.toast(r.error || 'Razón social principal actualizada'); };
  App.cambios.facturaEquipo = async el => { const r = await S.facturarEquipo(el.dataset.id, el.value, yo()); UI.toast(r.error || 'Facturación del equipo actualizada'); };
  const campo = (name, t, o = {}) => `<label class="campo"><span>${t}</span><input name="${name}" type="${o.type || 'text'}" value="${esc(o.value || '')}" placeholder="${esc(o.ph || '')}"></label>`;
  const modalAlta = (titulo, form, cliente, campos) => UI.modal({ titulo, cuerpo: () => `<form data-form="${form}" data-cliente="${cliente}" class="apilado">${campos}<p class="error" data-error role="alert"></p><button class="btn btn-p">Guardar</button></form>` });
  App.acciones.razonNueva = el => modalAlta('Nueva razón social', 'razonNueva', el.dataset.cliente, `<p class="ayuda">Se suma a esta misma cuenta: el cliente no se duplica.</p>${campo('nombre', 'Razón social')}${campo('cuit', 'CUIT', { ph: '30-00000000-0' })}${campo('iva', 'Condición de IVA', { value: 'Responsable inscripto' })}${campo('domicilio', 'Domicilio fiscal')}<label class="check"><input type="checkbox" name="principal" value="1">Usarla como principal</label>`);
  App.formularios.razonNueva = f => UI.resolver(f, S.agregarRazon(f.dataset.cliente, UI.datos(f), yo()), { cerrar: true, toast: 'Razón social agregada' });
  App.acciones.contactoNuevo = el => modalAlta('Nuevo contacto', 'contactoNuevo', el.dataset.cliente, campo('nombre', 'Nombre y apellido') + campo('puesto', 'Rol en la empresa') + campo('telefono', 'Teléfono', { type: 'tel' }) + campo('mail', 'Mail', { type: 'email' }) + '<p class="ayuda">Para que pueda ingresar al portal, pedile la cuenta al Administrador General.</p>');
  App.formularios.contactoNuevo = f => UI.resolver(f, S.agregarContacto(f.dataset.cliente, UI.datos(f), yo()), { cerrar: true, toast: 'Contacto agregado' });
  App.acciones.equipoNuevo = el => {
    const id = el.dataset.cliente;
    modalAlta('Nuevo equipo', 'equipoNuevo', id, campo('modelo', 'Modelo') + campo('serie', 'Número de serie') + campo('lote', 'Lote') + campo('direccion', 'Dirección de instalación') + campo('localidad', 'Localidad') +
      `<label class="campo"><span>Factura a</span><select name="razonId">${UI.select(S.razonesDe(id).map(r => [r.id, r.nombre]), (S.razonPrincipal(id) || {}).id)}</select></label><label class="campo"><span>Contacto en sitio</span><select name="contactoId">${UI.select(S.contactosDe(id).map(x => [x.id, x.nombre]), '')}</select></label>` +
      campo('instalado', 'Fecha de instalación', { type: 'date' }) + campo('garantiaHasta', 'Garantía hasta', { type: 'date' }));
  };
  App.formularios.equipoNuevo = f => UI.resolver(f, S.agregarEquipo(f.dataset.cliente, UI.datos(f), yo()), { cerrar: true, toast: 'Equipo agregado' });

  /* ---------- Ficha interna del equipo ---------- */
  function equipoDetalle(id) {
    const e = S.equipo(id);
    if (!e) return cabecera('Equipo no encontrado', '');
    const piezas = S.historialPiezas(id), cobros = S.cobrosEquipo(id).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const p = e.contactoId ? S.contacto(e.contactoId) : null, razones = S.razonesDe(e.clienteId);
    return `<a class="volver" href="${BASE}/clientes/${e.clienteId}">${icono('volver')}${esc(S.cliente(e.clienteId).nombre)}</a>` +
      cabecera(esc(e.modelo), `Serie <span class="mono">${esc(e.serie)}</span> · lote <span class="mono">${esc(e.lote) || '—'}</span>`, `${garantiaChip(e)}${operacionChip(e)}${S.tallerDe(id) ? `<a class="btn" href="${BASE}/casos/${S.tallerDe(id).numero}">${icono('herramienta')}Está en el taller</a>` : `<button type="button" class="btn" data-accion="ingresoTaller" data-cliente="${e.clienteId}" data-equipo="${id}">${icono('herramienta')}Ingresar al taller</button>`}<button type="button" class="btn" data-accion="editarEquipo" data-id="${id}">Actualizar ficha</button><button type="button" class="btn btn-p" data-accion="nuevoCaso" data-cliente="${e.clienteId}" data-equipo="${id}">${icono('mas')}Nuevo caso</button>`) +
      (Catalogo.de(e) ? `<div class="vitrina">${App.miniatura(e, 'vitrina-foto')}</div>` : '') +
      `<div class="dos">
        ${seccion('Ficha interna', kv([['Dirección', `${esc(e.direccion)}, ${esc(e.localidad)}`], ['Contacto en sitio', p ? `${esc(p.nombre)} · ${esc(p.telefono)}` : ''],
          ['Factura a', razones.length > 1 ? `<select class="sel-mini" data-cambio="facturaEquipo" data-id="${e.id}" aria-label="Factura a">${UI.select(razones.map(r => [r.id, r.nombre]), e.razonId)}</select>` : esc((S.razon(e.razonId) || {}).nombre || '')],
          ['Instalado', fecha(e.instalado)], ['Garantía', `${S.garantiaVigente(e) ? 'Activa hasta' : 'Vencida el'} ${fecha(e.garantiaHasta)}`], ['Uso acumulado', `<span class="mono">${U.num(e.uso)} h</span>`], ['Colocación del cabezal', e.cabezal ? fecha(e.cabezal) : 'No usa o sin dato']]), `<span class="solo">${icono('candado')}Interna</span>`)}
        ${seccion('Datos previos de instalación', kv([['Estado del lugar', esc(e.pre.estadoLugar)], ['Requisitos eléctricos', esc(e.pre.electrico)], ['Espacio', esc(e.pre.espacio)], ['Observaciones', esc(e.pre.observaciones)]]))}
      </div>` +
      seccion('Códigos de activación', tabla(['Tipo', 'Código', 'Cargado'], e.codigos.map(k => ({ celdas: [esc(k.tipo), `<span class="mono">${esc(k.codigo)}</span> <button type="button" class="btn-link" data-accion="copiar" data-texto="${esc(k.codigo)}">Copiar</button>`, fecha(k.fecha)] })), { vacio: 'Sin códigos cargados.' }) +
        `<form data-form="codigo" data-id="${id}" class="en-fila"><label class="campo"><span>Tipo</span><input name="tipo" placeholder="Ej.: Activación RIP"></label><label class="campo crece"><span>Código</span><input name="codigo" class="mono"></label><button class="btn">Agregar código</button><p class="error" data-error role="alert"></p></form>`) +
      App.reparacionesEquipo(id) +
      seccion('Piezas cambiadas por garantía', tabla(['Recibida', 'Pieza', 'Caso', 'Guía'], piezas.map(c => ({ celdas: [fecha(c.envio.recibido), esc(c.pieza), linkCaso(c), `<span class="mono">${esc(c.envio.guia)}</span>`] })), { vacio: 'No se cambiaron piezas por garantía.' })) +
      seccion('Cobros y servicios facturados', tabla(['Fecha', 'Concepto', 'Razón social', 'Estado', 'Importe'], cobros.map(k => ({ celdas: [fecha(k.fecha), esc(k.concepto), esc((S.razon(k.razonId) || {}).nombre || '—'), chip(k.estado, k.estado === 'Cobrado' ? 'ok' : 'aviso'), `<span class="mono">${usd(k.monto)}</span>`] })), { vacio: 'Sin cobros registrados.' })) +
      seccion('Historial de casos', tablaCasos(S.casosEquipo(id).sort((a, b) => b.creado.localeCompare(a.creado)), { sinCliente: true, vacio: 'Este equipo no tiene casos.' }));
  }
  App.formularios.codigo = f => { const d = UI.datos(f); return UI.resolver(f, S.agregarCodigo(f.dataset.id, d.tipo, d.codigo, yo()), { toast: 'Código guardado' }); };
  App.acciones.editarEquipo = el => {
    const e = S.equipo(el.dataset.id);
    const area = (n, t, v) => `<label class="campo"><span>${t}</span><textarea name="${n}" rows="2">${esc(v)}</textarea></label>`;
    UI.modal({ titulo: `Actualizar ficha · ${e.serie}`, ancho: 'ancho', cuerpo: () => `<form data-form="ficha" data-id="${e.id}" class="apilado"><div class="grilla">
      ${campo('direccion', 'Dirección de instalación', { value: e.direccion })}${campo('localidad', 'Localidad', { value: e.localidad })}
      ${campo('uso', 'Uso acumulado (h)', { type: 'number', value: String(e.uso) })}${campo('cabezal', 'Colocación del cabezal', { type: 'date', value: e.cabezal })}
      ${campo('garantiaHasta', 'Garantía hasta', { type: 'date', value: e.garantiaHasta })}<label class="campo"><span>Estado operativo</span><select name="operacion">${UI.select(Object.entries(OPERACION).map(([k, v]) => [k, v[0]]), e.operacion)}</select></label>
      </div>${area('estadoLugar', 'Estado del lugar', e.pre.estadoLugar)}${area('electrico', 'Requisitos eléctricos', e.pre.electrico)}${area('espacio', 'Espacio', e.pre.espacio)}${area('observaciones', 'Observaciones de instalación', e.pre.observaciones)}
      <p class="ayuda">Cada cambio queda registrado con el valor anterior.</p><p class="error" data-error role="alert"></p><button class="btn btn-p">Guardar cambios</button></form>` });
  };
  App.formularios.ficha = f => {
    const d = UI.datos(f), { estadoLugar, electrico, espacio, observaciones, ...resto } = d;
    return UI.resolver(f, S.actualizarEquipo(f.dataset.id, Object.assign(resto, { pre: { estadoLugar, electrico, espacio, observaciones } }), yo()), { cerrar: true, toast: 'Ficha actualizada' });
  };

  /* ---------- Garantías y envíos: recordatorios primero, después cada garantía en su etapa ---------- */
  const TIPOS_GARANTIA = ['sin-derivar', 'sin-respuesta', 'sin-guia', 'rechazada', 'demorado'];
  const recordatoriosEnvios = () => S.recordatorios().filter(r => TIPOS_GARANTIA.includes(r.tipo) || (r.tipo === 'sin-movimiento' && ['repuesto', 'insumos'].includes(S.caso(r.casoId).tipo)));
  const tiempo = h => (h < 24 ? `hace ${Math.round(h)} h` : `hace ${U.plural(Math.floor(h / 24), 'día', 'días')}`);
  const accionRec = (r, c) => r.acciones.map(a => ({
    mail: `<button type="button" class="btn btn-sm" data-accion="recordarMail" data-caso="${c.id}">Recordar por mail</button>`,
    grupo: `<button type="button" class="btn btn-sm btn-wa" data-accion="grupoFab" data-caso="${c.id}">${icono('whatsapp')}Grupo HanColor</button>`,
    whatsapp: `<button type="button" class="btn btn-sm btn-wa" data-accion="whatsapp" data-caso="${c.id}">${icono('whatsapp')}Cliente</button>`,
    abrir: `<a class="btn btn-sm" href="${BASE}/casos/${c.numero}">Abrir</a>`,
  }[a])).join('') + `<button type="button" class="btn-link" data-accion="posponer" data-caso="${c.id}">Posponer 1 día</button>`;
  let qRastreo = '';
  const rastreo = () => {
    if (!qRastreo.trim()) return '<p class="nada">Buscá por número de caso, número de pedido o guía aérea.</p>';
    const r = S.rastrear(qRastreo);
    if (!r.length) return vacio(`No hay nada con "${qRastreo}".`);
    return r.slice(0, 3).map(c => `<div class="rastro"><p class="rastro-h">${linkCaso(c)} <span>${esc(S.cliente(c.clienteId).nombre)}</span>${estado(c)}</p>${Recorrido.panel(recorrido(c), { href: `${BASE}/casos/${c.numero}`, enlace: 'Abrir el caso' })}</div>`).join('');
  };
  const ETAPAS = [
    ['Sin derivar', c => ['nuevo', 'revision'].includes(c.estado), c => c.creado],
    ['Esperando a HanColor', c => c.estado === 'fabrica', c => c.fabrica.derivado],
    ['Aprobada, falta despacho', c => c.estado === 'aprobado', c => c.fabrica.respondido],
    ['En camino', c => c.estado === 'despachado', c => c.envio.despachado],
    ['Para definir o cerrar', c => ['recibido', 'rechazado'].includes(c.estado), c => (c.fabrica && c.fabrica.respondido) || c.creado],
  ];
  function envios() {
    const recs = recordatoriosEnvios(), conAlerta = new Set(recs.map(r => r.casoId));
    const grupo = S.avisosGrupo().filter(w => w.estado === 'programado').sort((a, b) => a.enviarDesde.localeCompare(b.enviarDesde));
    const repuestos = S.db.casos.filter(c => c.tipo === 'repuesto' && S.abierto(c));
    return cabecera('Garantías y envíos', 'Recordatorios, derivaciones a HanColor y seguimiento de cada paquete.', App.relojChina()) +
      seccion('Recordatorios', recs.length ? `<ul class="recs">${recs.map(r => { const c = S.caso(r.casoId); return `<li class="rec sev-${r.severidad}"><span class="rec-i">${icono('alerta')}</span>
          <div><b>${esc(r.titulo)} · ${tiempo(r.horas)}</b><small>${linkCaso(c)} · ${App.estrella(c.clienteId)}${esc(S.cliente(c.clienteId).nombre)} · ${esc(S.titulo(c))}${c.ultimoRecordatorio ? ` · último recordatorio ${U.hace(c.ultimoRecordatorio)}` : ''}</small></div>
          <span class="acciones">${accionRec(r, c)}</span></li>`; }).join('')}</ul>` : `<p class="alerta t-ok">${icono('ok')}<span>Todo al día: no hay garantías ni envíos demorados.</span></p>`, `<span class="cuenta-h mono">${recs.length}</span>`) +
      (grupo.length ? seccion('Avisos programados al grupo de HanColor', `<ul class="lista">${grupo.map(w => { const listo = S.listoParaEnviar(w); return `<li><div><b><span class="mono">${w.casoId}</span> · ${listo ? 'Listo para enviar: en China es horario laboral' : `Se habilita ${U.cuando(w.enviarDesde)}`}</b><small>${esc(w.cuerpo.split('\n').slice(1, 3).join(' · '))} · programado por ${esc(w.quien)}</small></div>
          ${listo ? `<a class="btn btn-sm btn-wa btn-p" href="${esc(U.waLink('', w.cuerpo))}" target="_blank" rel="noopener" data-accion="enviarProgramado" data-id="${w.id}">${icono('whatsapp')}Enviar al grupo</a>` : chip('Programado', 'aviso')}</li>`; }).join('')}</ul>`) : '') +
      seccion('Garantías por etapa', `<div class="tablero etapas">${ETAPAS.map(([nombre, f, desde]) => {
        const col = repuestos.filter(f).sort((a, b) => desde(a).localeCompare(desde(b)));
        return `<section class="col"><h2>${nombre} <span class="mono">${col.length}</span></h2>${col.map(c => `<a class="tarjeta${conAlerta.has(c.id) ? ' alerta-t' : ''}" href="${BASE}/casos/${c.numero}"><span class="t-h"><span class="mono">${c.numero}</span>${conAlerta.has(c.id) ? `<span class="t-al">${icono('alerta')}</span>` : ''}</span><b>${App.estrella(c.clienteId)}${esc(S.cliente(c.clienteId).nombre)}</b><small>${esc(c.pieza)} · ${esc(c.equipoId ? S.equipo(c.equipoId).modelo : '')}</small><span class="t-f">${estado(c)}<small>${U.hace(desde(c))}</small></span></a>`).join('') || '<p class="nada">Nada acá.</p>'}</section>`;
      }).join('')}</div>`) +
      seccion('Rastreo', `<div class="filtros"><label class="campo crece"><span>Número de caso, pedido o guía aérea</span><input type="search" id="q-rastreo" value="${esc(qRastreo)}" data-entrada="rastreo" placeholder="Ej.: AWB 176-4410 2290, PED-2026-0128 o CASO-2026-0131"></label></div><div id="res-rastreo" aria-live="polite">${rastreo()}</div>`) +
      seccion('En camino ahora', listaEnCamino());
  }
  App.entradas.rastreo = el => { qRastreo = el.value; $('#res-rastreo').innerHTML = rastreo(); Recorrido.activar($('#res-rastreo')); };

  /* ---------- Fuera de horario: ordenado por importancia ---------- */
  function consultas() {
    const cola = S.colaFueraDeHorario(), listas = S.db.consultas.filter(q => q.estado === 'atendida').sort((a, b) => b.atendidaEl.localeCompare(a.atendidaEl));
    const TIPO = { consulta: ['Consulta', 'neutro'], pedido: ['Pedido', 'info'], mensaje: ['Mensaje', 'info'] };
    const fila = x => {
      const p = S.contacto(x.contactoId);
      const acc = x.tipo === 'consulta'
        ? `<button type="button" class="btn btn-sm btn-wa btn-p" data-accion="responderConsulta" data-id="${x.id}">${icono('whatsapp')}Responder</button><button type="button" class="btn btn-sm" data-accion="nuevoCaso" data-cliente="${x.clienteId}" data-contacto="${x.contactoId}" data-consulta="${x.id}">Abrir un caso</button>`
        : `<a class="btn btn-sm btn-p" href="${BASE}/casos/${x.casoId}">${x.tipo === 'pedido' ? 'Tomar el pedido' : 'Responder'}</a>`;
      return `<li class="imp-${x.imp.nivel}"><span class="imp-b">${chip(...IMPORTANCIA[x.imp.nivel])}</span>
        <div><p>${chip(...TIPO[x.tipo])} ${App.estrella(x.clienteId)}<b>${esc(S.cliente(x.clienteId).nombre)}</b> · ${esc(p.nombre)} · <a href="tel:${U.digitos(p.telefono)}">${esc(p.telefono)}</a></p><p>${esc(x.texto)}</p>
          <small>Llegó ${fechaHora(x.fecha)} · ${esc(x.imp.motivos.join(' · '))}${x.casoId ? ' · ' + x.casoId : ''}</small></div>
        <span class="acciones">${acc}</span></li>`;
    };
    return cabecera('Fuera de horario', `Lo que llegó fuera de ${U.HORARIO.texto}, ordenado por importancia: primero los clientes prioridad y la urgencia, y a igual importancia, por orden de llegada.`) +
      seccion('En cola', cola.length ? `<ol class="cola">${cola.map(fila).join('')}</ol>` : vacio('No queda nada en cola.')) +
      seccion('Consultas respondidas', tabla(['Atendida', 'Cliente', 'Consulta', 'Respuesta', 'Por'], listas.map(q => ({ celdas: [fechaHora(q.atendidaEl), esc(S.cliente(q.clienteId).nombre), esc(q.texto), esc(q.respuesta), esc(q.atendidaPor)] })), { vacio: 'Todavía no se respondió ninguna.' }));
  }
  const rc = { id: '', texto: '' };
  const cuerpoConsulta = () => {
    const q = S.db.consultas.find(x => x.id === rc.id), p = S.contacto(q.contactoId);
    return `<form data-form="consulta" class="apilado"><blockquote>${esc(q.texto)}<small>${esc(p.nombre)} · ${esc(p.telefono)} · ${fechaHora(q.recibida)}</small></blockquote>
      <label class="campo"><span>Respuesta</span><textarea name="respuesta" rows="3" data-entrada="respConsulta">${esc(rc.texto)}</textarea></label>
      <p class="ayuda">Se manda por WhatsApp a ${esc(p.nombre)} y la consulta sale de la cola.</p><p class="error" data-error role="alert"></p>
      <div class="fin"><a id="rc-abrir" class="btn btn-wa btn-p" href="${esc(U.waLink(p.telefono, S.textoRespuestaConsulta(q, rc.texto)))}" target="_blank" rel="noopener" data-accion="consultaWa">${icono('whatsapp')}Responder por WhatsApp</a></div></form>`;
  };
  App.acciones.responderConsulta = el => { Object.assign(rc, { id: el.dataset.id, texto: '' }); UI.modal({ titulo: 'Responder consulta', cuerpo: cuerpoConsulta }); };
  App.entradas.respConsulta = el => { rc.texto = el.value; const q = S.db.consultas.find(x => x.id === rc.id); $('#rc-abrir').href = U.waLink(S.contacto(q.contactoId).telefono, S.textoRespuestaConsulta(q, rc.texto)); };
  App.acciones.consultaWa = async (el, e) => {
    if (!rc.texto.trim()) { e.preventDefault(); UI.fallo($('#modal'), 'Anotá qué respondiste.'); return; }
    const r = await S.atenderConsulta(rc.id, rc.texto, yo(), { whatsapp: true });
    if (r.error) { UI.fallo($('#modal'), r.error); return; }
    UI.cerrarModal(); UI.toast('Consulta respondida por WhatsApp', { tono: 'ok' });
  };
  App.formularios.consulta = () => { const a = $('#rc-abrir'); if (a) a.click(); };

  /* ---------- Comunicaciones: novedades internas, WhatsApp a clientes y HanColor ---------- */
  let pestCom = 'novedades';
  function comunicaciones() {
    const nov = S.db.novedades.slice().sort((a, b) => b.fecha.localeCompare(a.fecha)).filter(n => cartera === 'todos' || n.coordinadorId === App.estado.coord);
    const wa = S.db.comunicaciones.filter(w => w.para === 'cliente').sort((a, b) => b.fecha.localeCompare(a.fecha));
    const hc = S.db.comunicaciones.filter(w => w.para !== 'cliente').sort((a, b) => b.fecha.localeCompare(a.fecha));
    const sinLeer = nov.filter(n => !n.leido).map(n => n.id);
    const PEST = [['novedades', `Novedades (${sinLeer.length} sin leer)`], ['whatsapp', `WhatsApp a clientes (${wa.length})`], ['hancolor', `HanColor (${hc.length})`]];
    const ESTADO_W = { enviado: ['Enviado', 'ok'], programado: ['Programado', 'aviso'], simulado: ['Registrado, sin enviar', 'aviso'], pendiente: ['Saliendo…', 'neutro'], error: ['No salió', 'peligro'] };
    const reintentar = w => (w.canal === 'mail' && (['error', 'simulado'].includes(w.estado) || (w.estado === 'pendiente' && Date.now() - U.aFecha(w.fecha) > 120000)) ? `${w.error ? `<p class="error">${esc(w.error)}</p>` : ''}<button type="button" class="btn btn-sm btn-p" data-accion="reintentarMail" data-id="${w.id}">Mandar de nuevo</button>` : '');
    const cuerpo = {
      novedades: () => (nov.length ? `<ul class="lista">${nov.map(n => `<li class="${n.leido ? '' : 'nuevo'}"><div><b>${esc(n.texto)}</b><small>${fechaHora(n.fecha)} · ${U.hace(n.fecha)}</small></div>${n.casoId ? `<a class="btn btn-sm" href="${BASE}/casos/${n.casoId}" data-accion="leerAviso" data-id="${n.id}">Ver caso</a>` : `<a class="btn btn-sm" href="${BASE}/consultas" data-accion="leerAviso" data-id="${n.id}">Ver la cola</a>`}</li>`).join('')}</ul>` : vacio('Sin novedades.')) +
        (sinLeer.length ? `<button type="button" class="btn" data-accion="leerTodas" data-ids="${sinLeer.join(',')}">Marcar todas como leídas</button>` : ''),
      whatsapp: () => (wa.length ? `<ul class="mails">${wa.map(w => `<li><details data-d="${w.id}"><summary><span class="mail-a"><b>${icono('whatsapp')}${esc(w.destinatario)}</b><small>${fechaHora(w.fecha)} · ${esc(w.quien)}${w.casoId ? ' · ' + w.casoId : ' · respuesta a consulta'}</small></span></summary><div><p>${esc(w.cuerpo).replace(/\n/g, '<br>')}</p>${w.casoId ? `<a class="btn btn-sm" href="${BASE}/casos/${w.casoId}">Abrir el caso</a>` : ''}</div></details></li>`).join('')}</ul>` : vacio('Todavía no se mandó ningún WhatsApp.')),
      hancolor: () => `<p class="ayuda">Los mails a HanColor salen solos ante cada derivación o novedad. El grupo de WhatsApp se avisa a mano, según el horario de China. ${App.relojChina()}</p>` +
        (hc.length ? `<ul class="mails">${hc.map(w => `<li><details data-d="${w.id}"><summary><span class="mail-a"><b>${w.canal === 'mail' ? esc(w.asunto) : `${icono('whatsapp')}Grupo HanColor · ${esc(w.casoId)}`}</b><small>${w.canal === 'mail' ? 'Mail' : 'WhatsApp'} · ${fechaHora(w.fecha)} · ${esc(w.quien)}</small></span>${chip(...(ESTADO_W[w.estado] || ESTADO_W.enviado))}</summary><div><p>${esc(w.cuerpo).replace(/\n/g, '<br>')}</p><span class="acciones izq"><a class="btn btn-sm" href="${BASE}/casos/${w.casoId}">Abrir el caso</a>${reintentar(w)}</span></div></details></li>`).join('')}</ul>` : vacio('Sin comunicaciones con HanColor.')),
    }[pestCom]();
    return cabecera('Comunicaciones', 'Al cliente se le escribe por WhatsApp desde cada caso; a HanColor, por mail y por el grupo de WhatsApp.') +
      `<div class="pestanas" role="tablist">${PEST.map(([k, t]) => `<button type="button" role="tab" aria-selected="${k === pestCom}" data-accion="pestCom" data-v="${k}">${t}</button>`).join('')}</div>` + `<div class="apilado">${cuerpo}</div>`;
  }
  App.acciones.reintentarMail = async el => { const r = await S.reintentarMail(el.dataset.id); if (r.error) UI.toast(r.error); };
  App.acciones.pestCom = el => { pestCom = el.dataset.v; App.pintar(); };

  /* ---------- Historial general ---------- */
  let qHist = '', topeHist = 100;
  const registros = () => {
    const q = U.clave(qHist);
    const lista = S.auditoria(a => !q || [a.quien, a.accion, a.detalle, a.casoId, a.rol, a.clienteId && S.cliente(a.clienteId).nombre].some(v => v && U.clave(v).includes(q)));
    return `<p class="cuenta">${U.plural(lista.length, 'registro', 'registros')}</p>` + tabla(['Fecha y hora', 'Quién', 'Qué hizo', 'Detalle', 'Caso'], lista.slice(0, topeHist).map(a => ({ celdas: [`<span class="mono">${fechaHoraSeg(a.fecha)}</span>`, `${esc(a.quien)}<small>${esc(a.rol)}</small>`, esc(a.accion), `<span class="det">${esc(a.detalle)}</span>`, a.casoId ? `<a class="mono" href="${BASE}/casos/${a.casoId}">${a.casoId}</a>` : '—'] })), { vacio: 'Sin registros.' }) +
      (lista.length > topeHist ? '<button type="button" class="btn" data-accion="masHistorial">Ver más</button>' : '');
  };
  const historial = () => cabecera('Historial', 'Registro de auditoría: quién, qué hizo y cuándo. Solo se agrega: no se edita ni se borra.') +
    `<div class="filtros"><label class="campo crece"><span>Buscar</span><input type="search" id="q-hist" value="${esc(qHist)}" data-entrada="historial" placeholder="Persona, acción, caso o cliente"></label></div><div id="res-hist">${registros()}</div>`;
  App.entradas.historial = el => { qHist = el.value; topeHist = 100; $('#res-hist').innerHTML = registros(); };
  App.acciones.masHistorial = () => { topeHist += 200; $('#res-hist').innerHTML = registros(); };

  /* ---------- Marco ---------- */
  const NAV = [['', 'Bandeja', 'inicio'], ['casos', 'Casos', 'lista'], ['clientes', 'Clientes', 'usuario'], ['envios', 'Garantías y envíos', 'camion'], ['taller', 'Taller', 'herramienta'], ['consultas', 'Fuera de horario', 'reloj'], ['comunicaciones', 'Comunicaciones', 'whatsapp'], ['informes', 'Fallas', 'grafico'], ['datos', 'Datos y Claude', 'brillo'], ['historial', 'Historial', 'candado']];
  App.vistas.coordinacion = ruta => {
    const mios = c => c.coordinadorId === App.estado.coord;
    const cuenta = {
      '': S.db.casos.filter(c => S.abierto(c) && mios(c) && S.grupo(c) === 'atender').length,
      envios: recordatoriosEnvios().length,
      taller: App.alertasTaller().length,
      datos: S.revisionDatos().length,
      consultas: S.colaFueraDeHorario().length,
      comunicaciones: S.db.novedades.filter(n => !n.leido && n.coordinadorId === App.estado.coord).length,
    };
    const actual = ruta.seccion === 'equipos' ? 'clientes' : ruta.seccion;
    const FICHA = { casos: 'caso', clientes: 'cliente', equipos: 'equipo' }[ruta.seccion];
    if (FICHA && ruta.id) S.traerHistorial(FICHA, ruta.id);
    let cuerpo;
    if (ruta.seccion === 'casos') cuerpo = ruta.id ? casoDetalle(ruta.id) : casos(ruta);
    else if (ruta.seccion === 'clientes') cuerpo = ruta.id ? clienteDetalle(ruta.id) : clientes();
    else if (ruta.seccion === 'equipos' && ruta.id) cuerpo = equipoDetalle(ruta.id);
    else if (ruta.seccion === 'envios') cuerpo = envios();
    else if (ruta.seccion === 'taller') cuerpo = ruta.id === 'repuestos' ? App.stockHTML() : App.tallerHTML();
    else if (ruta.seccion === 'datos') cuerpo = App.datosHTML();
    else if (ruta.seccion === 'consultas') cuerpo = consultas();
    else if (ruta.seccion === 'comunicaciones') cuerpo = comunicaciones();
    else if (ruta.seccion === 'informes') cuerpo = App.informesHTML();
    else if (ruta.seccion === 'historial') cuerpo = historial();
    else cuerpo = bandeja();
    return `<div class="marco"><nav class="lateral" aria-label="Secciones de Coordinación">${NAV.map(([s, t, i]) => `<a href="${BASE}${s ? '/' + s : ''}"${actual === s ? ' aria-current="page"' : ''}>${icono(i)}<span>${t}</span>${cuenta[s] ? `<em class="mono">${cuenta[s]}</em>` : ''}</a>`).join('')}</nav><div class="contenido">${cuerpo}</div></div>`;
  };
})();
