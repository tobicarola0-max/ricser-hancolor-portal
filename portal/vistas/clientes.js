/* Portal de clientes. Los casos llegan por Store.vistaCliente(): sin notas internas, costos, observaciones de campo,
   pasos internos ni conversación con la fábrica. De los equipos no se muestra la ficha interna. Los insumos no se
   gestionan desde acá. Cada persona ve toda su empresa, y solo su empresa: lo recorta la base. */
import { U } from '../util.js';
import { Catalogo } from '../catalogo.js';
import { Store } from '../almacen.js';
import { App, UI } from '../ui.js';
import { Recorrido } from '../recorrido.js';

(() => {
  const { esc, fecha, fechaHora, dia, hora } = U;
  const S = Store;
  const { icono, chip, kv, vacio } = UI;
  const yo = () => App.actor();
  const BASE = '/clientes';
  let filtro = 'activos';
  const seg = { q: '', numero: '' };

  const persona = () => S.contacto(App.estado.contacto);
  const empresa = () => S.cliente(persona().clienteId);
  const misEquipos = () => S.equiposDe(empresa().id);
  const misCasos = () => S.casosDe(empresa().id).filter(c => c.tipo !== 'insumos').sort((a, b) => b.creado.localeCompare(a.creado)).map(S.vistaCliente);
  const recorrido = v => S.recorridoCliente(v);
  /* Lo más útil para mirar primero: lo que está viajando, después lo que tiene turno */
  const peso = v => (['despachado', 'listo'].includes(v.estado) ? 0 : v.turno ? 1 : 2);
  const activos = () => misCasos().filter(v => !v.finalizado).sort((a, b) => peso(a) - peso(b) || b.creado.localeCompare(a.creado));

  const PEDIDOS = [
    ['repuesto', 'Repuesto', 'Piezas que podés cambiar vos', 'equipo'],
    ['remoto', 'Soporte remoto', 'Migración, calibración, capacitación o consulta', 'video'],
    ['visita', 'Visita técnica', 'Preventivo o una falla del equipo', 'mapa'],
  ];
  const acciones = equipo => `<ul class="pedir">${PEDIDOS.map(([k, t, d, i]) => `<li><a href="${BASE}/nuevo/${k}${equipo ? '?equipo=' + equipo : ''}">${icono(i)}<span><b>${t}</b><small>${d}</small></span></a></li>`).join('')}</ul>`;

  const filaPedido = v => `<li><a href="${BASE}/pedidos/${v.numero}" class="pedido">
    ${App.miniatura(v.equipo ? v.equipo.foto : '')}
    <span class="p-t"><b>${esc(v.titulo)}</b><span>${esc(v.tipoNombre)}${v.equipo ? ' · ' + esc(v.equipo.modelo) : ''}</span><small><span class="mono">${v.numero}</span> · ${fecha(v.creado)} · ${esc(v.pidio)}</small></span>
    <span class="p-estado">${chip(v.estadoTexto, v.tono)}${v.turno && !v.finalizado ? `<small>${dia(v.turno)} ${hora(v.turno)}</small>` : ''}</span>
    ${v.finalizado ? '' : `<span class="p-riel">${Recorrido.riel(recorrido(v))}<small>${esc(recorrido(v).donde)}</small></span>`}</a></li>`;
  const listaPedidos = (l, texto) => (l.length ? `<ul class="pedidos">${l.map(filaPedido).join('')}</ul>` : vacio(texto));

  const tarjetaEquipo = (e, casos) => {
    const n = casos.filter(v => v.equipoId === e.id && !v.finalizado).length;
    return `<li><a href="${BASE}/equipos/${e.id}">${App.miniatura(e, 'eq-foto')}<span class="eq-t"><b>${esc(e.modelo)}</b><span>${esc(e.direccion)}, ${esc(e.localidad)}</span><small class="mono">${esc(e.serie)}</small>${S.tallerDe(e.id) ? chip('En el taller', 'aviso') : n ? chip(U.plural(n, 'pedido en curso', 'pedidos en curso'), 'info') : chip('Sin pedidos abiertos', 'neutro')}</span></a></li>`;
  };
  const grillaEquipos = () => { const casos = misCasos(); return misEquipos().length ? `<ul class="equipos">${misEquipos().map(e => tarjetaEquipo(e, casos)).join('')}</ul>` : vacio('Todavía no hay equipos cargados.'); };

  const avisoHorario = () => (App.fueraDeHorario() ? `<p class="alerta t-aviso">${icono('reloj')}<span><b>Estamos fuera del horario de atención</b> (${U.HORARIO.texto}). Lo que cargues queda registrado y lo vemos por orden de importancia.</span></p>` : '');
  const titulo = (t, enlace = '') => `<div class="titulo-fila"><h2 class="sub">${t}</h2>${enlace}</div>`;

  /* ---------- Seguimiento: el módulo principal del inicio ---------- */
  function resultadoSeg() {
    if (seg.q.trim()) {
      const hit = S.rastrear(seg.q).find(c => c.clienteId === empresa().id && c.tipo !== 'insumos');
      if (!hit) return vacio(`No encontramos "${seg.q}" entre los pedidos de ${empresa().nombre}.`);
      const v = S.vistaCliente(hit);
      return Recorrido.panel(recorrido(v), { href: `${BASE}/pedidos/${v.numero}` });
    }
    const l = activos(), sel = l.find(v => v.numero === seg.numero) || l[0];
    return sel ? Recorrido.panel(recorrido(sel), { href: `${BASE}/pedidos/${sel.numero}` }) : vacio('No tenés pedidos en curso.');
  }
  function moduloSeguimiento() {
    const l = activos(), elegido = (l.find(v => v.numero === seg.numero) || l[0] || {}).numero;
    return `<section class="seguimiento" aria-labelledby="seg-t">
      <div class="seg-h"><h2 id="seg-t">${icono('camion')}Seguimiento</h2>
        <form data-form="seguirCliente" class="seguir-f" role="search"><label class="oculto" for="q-seg">Número de caso o guía</label><input id="q-seg" name="q" value="${esc(seg.q)}" placeholder="Número de caso o guía" autocomplete="off" spellcheck="false"><button class="btn btn-p">Buscar</button></form></div>
      ${l.length > 1 ? `<div class="fichas" role="group" aria-label="Pedidos en curso">${l.map(v => `<button type="button" class="ficha" data-accion="segCaso" data-n="${v.numero}" aria-pressed="${!seg.q && elegido === v.numero}"><span class="mono">${v.numero}</span><small>${esc(v.titulo)}</small></button>`).join('')}</div>` : ''}
      <div id="res-seg" aria-live="polite">${resultadoSeg()}</div></section>`;
  }
  App.formularios.seguirCliente = f => { seg.q = String(UI.datos(f).q || ''); App.pintar(); };
  App.acciones.segCaso = el => { seg.q = ''; seg.numero = el.dataset.n; App.pintar(); };

  function inicio() {
    const fuera = App.fueraDeHorario();
    const mias = S.db.consultas.filter(x => x.clienteId === empresa().id).sort((a, b) => b.recibida.localeCompare(a.recibida));
    const cola = S.colaFueraDeHorario();
    return `<header class="saludo"><h1>Hola, ${esc(persona().nombre.split(' ')[0])}</h1><p>${esc(empresa().nombre)}</p></header>
      ${avisoHorario()}
      <div class="cli-grid">
        <div class="cli-estado">${moduloSeguimiento()}</div>
        <section class="cli-acciones">${titulo('¿Qué necesitás?')}${acciones()}</section>
      </div>
      ${titulo('Mis equipos', `<a href="${BASE}/equipos">Ver todos</a>`)}${grillaEquipos()}
      ${fuera ? `<section class="bloque"><div class="bloque-h"><h2>Dejanos una consulta</h2></div><form data-form="consultaCliente" class="apilado"><label class="campo"><span>Tu consulta</span><textarea name="texto" rows="3" data-borrador="cq:${persona().id}"></textarea></label><p class="error" data-error role="alert"></p><button class="btn btn-p">Registrar consulta</button></form></section>` : ''}
      ${mias.length ? `<section class="bloque"><div class="bloque-h"><h2>Tus consultas</h2></div><ul class="lista">${mias.map(x => { const n = cola.findIndex(c => c.id === x.id); return `<li><div><b>${esc(x.texto)}</b><small>Recibida ${fechaHora(x.recibida)} · ${esc(S.contacto(x.contactoId).nombre)}${x.respuesta ? `<br>Respuesta: ${esc(x.respuesta)}` : ''}</small></div>${x.estado === 'atendida' ? chip('Respondida', 'ok') : chip(n >= 0 ? 'Recibida: te respondemos al abrir' : 'Recibida', 'aviso')}</li>`; }).join('')}</ul></section>` : ''}`;
  }
  App.formularios.consultaCliente = f => UI.resolver(f, S.registrarConsulta(empresa().id, persona().id, UI.datos(f).texto, yo()), { limpiar: 'cq:' + persona().id, toast: 'Consulta registrada' });

  /* ---------- Formularios de solicitud ---------- */
  function nuevo(tipo, equipoPrevio) {
    const meta = PEDIDOS.find(p => p[0] === tipo);
    if (!meta) return inicio();
    const k = 'cli_' + tipo, equipos = misEquipos(), razones = S.razonesDe(empresa().id);
    const elegido = App.borradores[k + ':eq'] || equipoPrevio || (equipos.length === 1 ? equipos[0].id : '');
    const listaEq = equipos.map(e => [e.id, e.modelo, `${e.direccion}, ${e.localidad} · ${e.serie}`, '', App.miniatura(e)]);
    const desc = (t, ph, o = {}) => `<label class="campo"><span>${t}</span><textarea name="descripcion" rows="${o.filas || 4}"${o.max ? ` maxlength="${o.max}"` : ''} data-borrador="${k}:d" placeholder="${ph}"></textarea></label>`;
    const equipo = UI.opciones('equipoId', listaEq, elegido, { leyenda: '¿Para qué equipo?', grande: true, borrador: k + ':eq' });
    const principal = S.razonPrincipal(empresa().id);
    const factura = razones.length > 1 ? `<label class="campo"><span>¿A qué razón social facturamos?</span><select name="razonId" data-borrador="${k}:rz">${UI.select([['', tipo === 'visita' ? `La principal: ${principal.nombre}` : 'La del equipo'], ...razones.map(r => [r.id, `${r.nombre} · CUIT ${r.cuit}`])], '')}</select></label>` : '';
    const eqVisita = tipo === 'visita' && equipoPrevio && S.equipo(equipoPrevio) && S.equipo(equipoPrevio).clienteId === empresa().id ? S.equipo(equipoPrevio) : null;
    const cuerpo = {
      repuesto: () => `${equipo}
        <label class="campo"><span>¿Qué repuesto necesitás?</span><select name="pieza" data-borrador="${k}:p">${UI.select([['', 'Elegí el repuesto'], ...S.PIEZAS_CLIENTE.map(x => [x, x])], '')}</select></label>
        <p class="ayuda">Solo figuran los repuestos que podés cambiar vos. ¿Necesitás otra pieza? <a href="${BASE}/nuevo/visita">Pedí una visita técnica</a>.</p>
        <div class="campo-foto"><p class="etiqueta">Foto del repuesto (obligatoria)</p><p class="ayuda">Con la foto te mandamos la pieza correcta.</p>${UI.selector(k + '_foto', { soloFoto: true })}</div>
        ${desc('Comentario (opcional)', 'Ej.: el damper de la línea cian pierde tinta', { filas: 3 })}${factura}`,
      remoto: () => `${equipo}${UI.opciones('subtipo', S.SUBTIPOS.map(s => [s, s, s.startsWith('Consulta') ? 'Si después hace falta la visita, se descuenta' : '']), App.borradores[k + ':s'] || '', { leyenda: 'Tipo de soporte', grande: true, borrador: k + ':s' })}
        ${UI.casillas('franjas', Object.entries(S.FRANJAS), { leyenda: '¿En qué horarios te queda cómodo que te contactemos?', borrador: k + ':fr' })}
        <label class="campo"><span>Aclaración de horario (opcional)</span><input name="horarioNota" data-borrador="${k}:hn" placeholder="Ej.: martes y jueves, después de las 10"></label>
        ${desc('¿Por qué lo pedís?', 'En pocas palabras: qué necesitás resolver', { filas: 3, max: 300 })}
        <p class="alerta t-info">${icono('reloj')}<span>El día y la hora te los confirma Coordinación por WhatsApp.</span></p>${factura}`,
      visita: () => `${eqVisita ? `<p class="alerta t-info">${icono('equipo')}<span>Para tu <b>${esc(eqVisita.modelo)}</b> de ${esc(eqVisita.direccion)}, ${esc(eqVisita.localidad)}.</span></p><input type="hidden" name="equipoId" value="${eqVisita.id}">` : ''}
        ${UI.opciones('estadoEquipo', [['preventivo', 'Servicio preventivo', 'Mantenimiento programado del equipo'], ['con-fallas', 'Hay una falla en el equipo', 'Algo no funciona como debería', 'media']], App.borradores[k + ':st'] || '', { leyenda: '¿Qué necesitás?', grande: true, borrador: k + ':st' })}
        ${desc('Contanos qué pasa', 'Si es una falla: qué hace el equipo y desde cuándo')}
        <p class="etiqueta">Fotos o videos (opcional)</p>${UI.selector(k, { soloMedia: true })}${factura}`,
    }[tipo]();
    return `<div class="formulario"><a class="volver" href="${BASE}">${icono('volver')}Inicio</a><header class="saludo"><h1>${meta[1]}</h1><p>${meta[2]}.</p></header>${avisoHorario()}
      <form data-form="pedidoCliente" data-tipo="${tipo}" class="apilado con-barra">${cuerpo}<div class="barra-fija"><p class="error" data-error role="alert"></p><button class="btn btn-p btn-block">Enviar pedido</button></div></form></div>`;
  }
  App.formularios.pedidoCliente = async f => {
    const tipo = f.dataset.tipo, k = 'cli_' + tipo, d = UI.datos(f);
    const archivos = (App.archivos[k] || []).concat(App.archivos[k + '_foto'] || []);
    const r = await S.crearCaso(Object.assign({}, d, { tipo, clienteId: empresa().id, contactoId: persona().id, franjas: new FormData(f).getAll('franjas'), archivos, canal: 'portal', fueraDeHorario: App.fueraDeHorario() }), yo());
    if (r.error) return UI.fallo(f, r.error);
    UI.limpiar(k);
    App.ir(`${BASE}/listo/${r.caso.numero}`);
  };
  function listo(numero) {
    const c = S.caso(numero);
    if (!c || c.clienteId !== empresa().id) return inicio();
    return `<div class="listo"><span class="ok-grande">${icono('ok')}</span><h1>Recibimos tu pedido</h1><p class="numero mono">${c.numero}</p>
      <p>${c.fueraDeHorario ? `Llegó fuera de horario: lo vemos apenas abrimos, ${U.HORARIO.texto}.` : 'Ya está en la bandeja de Coordinación.'}${c.tipo === 'remoto' ? ' El día y la hora te los confirmamos nosotros.' : ''}</p>
      <p class="ayuda">Coordinación te va a escribir por WhatsApp al ${esc(persona().telefono)}. Con este número podés seguir el pedido desde el inicio.</p>
      <a class="btn btn-p btn-block" href="${BASE}/pedidos/${c.numero}">Ver el pedido</a><a class="btn btn-block" href="${BASE}">Volver al inicio</a></div>`;
  }

  /* ---------- Mis servicios y pedidos ---------- */
  function pedidos() {
    const todos = misCasos(), abiertos = activos(), viejos = todos.filter(v => v.finalizado);
    return `<header class="saludo"><h1>Mis pedidos</h1><p>De toda la empresa, no solo los tuyos.</p></header>
      <div class="seg ancho-total" role="group" aria-label="Filtrar pedidos">${[['activos', `Activos (${abiertos.length})`], ['historial', `Historial (${viejos.length})`]].map(([k, t]) => `<button type="button" data-accion="filtroCli" data-v="${k}" aria-pressed="${filtro === k}">${t}</button>`).join('')}</div>
      ${filtro === 'activos' ? listaPedidos(abiertos, 'No tenés pedidos activos.') : listaPedidos(viejos, 'Todavía no hay pedidos finalizados.')}`;
  }
  App.acciones.filtroCli = el => { filtro = el.dataset.v; App.pintar(); };

  function pedido(numero) {
    const c = S.caso(numero);
    if (!c || c.clienteId !== empresa().id || c.tipo === 'insumos') return vacio('No encontramos ese pedido en tu empresa.', `<a class="btn" href="${BASE}/pedidos">Ver mis pedidos</a>`);
    const v = S.vistaCliente(c), k = 'ped_' + numero, env = v.envio;
    return `<a class="volver" href="${BASE}/pedidos">${icono('volver')}Mis pedidos</a>
      <header class="saludo"><h1>${esc(v.tipoNombre)}</h1><p><span class="mono">${v.numero}</span> · ${esc(v.titulo)}</p></header>
      ${Recorrido.panel(recorrido(v))}
      ${v.resolucion ? `<p class="alerta t-ok">${icono('ok')}<span><b>Cómo se resolvió:</b> ${esc(v.resolucion)}</span></p>` : ''}
      <div class="cli-dos">
      <section class="bloque"><div class="bloque-h"><h2>Detalle</h2></div>${v.equipo && v.equipo.foto ? App.miniatura(v.equipo.foto, 'foto-eq') : ''}${kv([
        ['Lo pidió', `${esc(v.pidio)} · ${fechaHora(v.creado)}`],
        v.equipo && ['Equipo', `${esc(v.equipo.modelo)} <span class="mono">${esc(v.equipo.serie)}</span>`],
        v.equipo && ['Dirección', `${esc(v.equipo.direccion)}, ${esc(v.equipo.localidad)}`],
        v.tipo === 'visita' && ['Servicio', v.estadoEquipo === 'Preventivo' ? 'Preventivo' : 'Falla en el equipo'],
        v.subtipo && ['Tipo de soporte', esc(v.subtipo)],
        v.taller && ['Dejaste', v.taller.accesorios.map(esc).join(', ') || 'Solo el equipo'],
        v.taller && v.taller.reparo && ['Reparó', esc(v.taller.reparo)],
        v.taller && !v.finalizado && ['Entrega estimada', v.taller.prometido ? U.dia(v.taller.prometido) : 'A confirmar'],
        v.contactoHorario && ['Horarios para contactarte', esc(v.contactoHorario.franjas.concat(v.contactoHorario.nota ? [v.contactoHorario.nota] : []).join(' · '))],
        (v.tipo === 'visita' || v.tipo === 'remoto') && ['Día y hora', v.turno ? `${dia(v.turno)} ${hora(v.turno)}${v.tecnico ? ' · ' + esc(v.tecnico) : ''}` : 'Coordinación te lo va a confirmar'],
        ['Factura a', esc(v.factura)],
        env && ['N° de pedido', `<span class="mono">${esc(env.pedido)}</span>`],
      ])}${v.descripcion ? `<p class="descripcion">${esc(v.descripcion)}</p>` : ''}</section>
      <div class="apilado">
      <section class="bloque"><div class="bloque-h"><h2>Mensajes con Coordinación</h2></div>${UI.hilo(v.mensajes, { propio: 'Cliente' })}
        <form data-form="mensajeCliente" data-caso="${numero}" class="redactar"><label class="campo"><span>Tu mensaje</span><textarea name="texto" rows="2" data-borrador="${k}:m"></textarea></label><div class="redactar-f"><small>Coordinación lo ve en su bandeja.</small><button class="btn btn-p">Enviar</button></div><p class="error" data-error role="alert"></p></form></section>
      <section class="bloque"><div class="bloque-h"><h2>Archivos</h2></div>${UI.adjuntos(v.adjuntos, { vacio: 'Todavía no hay archivos.' })}
        ${v.finalizado ? '' : `<form data-form="subirCliente" data-caso="${numero}" class="subir">${UI.selector(k, { soloMedia: true })}<p class="error" data-error role="alert"></p><button class="btn">Enviar archivos</button></form>`}</section>
      </div></div>`;
  }
  App.formularios.mensajeCliente = f => { const n = f.dataset.caso; return UI.resolver(f, S.mensaje(n, 'cliente', UI.datos(f).texto, yo(), { fueraDeHorario: App.fueraDeHorario() }), { limpiar: `ped_${n}:m`, toast: 'Mensaje enviado' }); };
  App.formularios.subirCliente = f => { const k = 'ped_' + f.dataset.caso; return UI.resolver(f, S.adjuntar(f.dataset.caso, App.archivos[k], yo()), { limpiar: k, toast: 'Archivos enviados' }); };

  /* ---------- Equipos (sin cambios de fondo) ---------- */
  const equipos = () => `<header class="saludo"><h1>Mis equipos</h1><p>${U.plural(misEquipos().length, 'equipo', 'equipos')} de ${esc(empresa().nombre)}.</p></header>${grillaEquipos()}`;

  function equipo(id) {
    const e = S.equipo(id);
    if (!e || e.clienteId !== empresa().id) return vacio('No encontramos ese equipo en tu empresa.', `<a class="btn" href="${BASE}/equipos">Ver mis equipos</a>`);
    const historia = misCasos().filter(v => v.equipoId === id), abiertos = historia.filter(v => !v.finalizado), cerrados = historia.filter(v => v.finalizado);
    const piezas = S.historialPiezas(id), m = Catalogo.de(e);
    return `<a class="volver" href="${BASE}/equipos">${icono('volver')}Mis equipos</a>
      <section class="eq-hero">
        ${m ? `<div class="eq-galeria"><div class="eq-grande"><img id="eq-grande" src="${m.fotos[0]}" alt="${esc(e.modelo)}"></div>
          ${m.fotos.length > 1 ? `<div class="eq-vistas" role="group" aria-label="Otras vistas">${m.fotos.map((f, i) => `<button type="button" data-accion="fotoEq" data-src="${f}" aria-pressed="${i === 0}" aria-label="Vista ${i + 1}"><img src="${f}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}</div>` : ''}
        <div class="eq-datos"><h1>${esc(e.modelo)}</h1>
          <p class="chips">${abiertos.length ? chip(U.plural(abiertos.length, 'pedido en curso', 'pedidos en curso'), 'info') : chip('Sin pedidos abiertos', 'ok')}</p>
          ${kv([['Número de serie', `<span class="mono">${esc(e.serie)}</span>`], ['Instalado en', `${esc(e.direccion)}, ${esc(e.localidad)}`], ['Fecha de instalación', fecha(e.instalado)], ['Factura a', esc((S.razon(e.razonId) || {}).nombre || '')]])}
        </div>
      </section>
      ${titulo('Pedir para este equipo')}${acciones(id)}
      ${abiertos.length ? `${titulo('En curso')}${listaPedidos(abiertos, '')}` : ''}
      ${m && m.specs.length ? `<section class="bloque"><div class="bloque-h"><h2>Información técnica</h2></div><dl class="specs">${m.specs.map(([kk, vv]) => `<div><dt>${esc(kk)}</dt><dd>${esc(vv)}</dd></div>`).join('')}</dl>
        ${m.materiales.length ? `<p class="etiqueta">Imprime sobre</p><ul class="materiales">${m.materiales.map(x => `<li><img src="${x.img}" alt="" loading="lazy"><span>${esc(x.n)}</span></li>`).join('')}</ul>` : ''}</section>` : ''}
      ${titulo('Historial técnico')}
      ${piezas.length ? `<p class="ayuda">Piezas cambiadas por garantía: ${piezas.map(x => `${esc(x.pieza)} (${fecha(x.envio.recibido)})`).join(', ')}.</p>` : ''}
      ${listaPedidos(cerrados, 'Este equipo todavía no tiene historial.')}`;
  }
  App.acciones.fotoEq = el => {
    document.getElementById('eq-grande').src = el.dataset.src;
    el.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el));
  };

  function facturacion() {
    const id = empresa().id;
    return `<header class="saludo"><h1>Facturación y usuarios</h1><p>${esc(empresa().nombre)}</p></header>
      <h2 class="sub">Mis datos de facturación</h2>
      <div class="cli-dos">${S.razonesDe(id).map(r => `<section class="bloque"><div class="bloque-h"><h2>${esc(r.nombre)}</h2>${r.principal && S.razonesDe(id).length > 1 ? chip('Principal', 'info') : ''}</div>${kv([['CUIT', `<span class="mono">${esc(r.cuit)}</span>`], ['Condición de IVA', esc(r.iva)], ['Domicilio fiscal', esc(r.domicilio)], ['Equipos que factura', esc(misEquipos().filter(e => e.razonId === r.id).map(e => e.modelo).join(', '))]])}</section>`).join('') || vacio('No hay razones sociales cargadas.')}</div>
      <p class="ayuda">${S.razonesDe(id).length > 1 ? 'Cuando pedís un servicio podés elegir a qué razón social facturamos. ' : ''}Para cambiar un dato, escribile a Coordinación.</p>
      <h2 class="sub">Usuarios de la empresa</h2>
      <section class="bloque"><ul class="lista">${S.contactosDe(id).map(p => `<li><div><b>${esc(p.nombre)}${p.id === persona().id ? ' (vos)' : ''}</b><small>${esc(p.puesto)} · ${esc(p.telefono)} · ${esc(p.mail)}</small></div>${S.conAcceso(p) ? chip('Con acceso', 'ok') : chip('Sin acceso')}</li>`).join('')}</ul></section>`;
  }

  const NAV = [['', 'Inicio', 'inicio'], ['pedidos', 'Pedidos', 'lista'], ['equipos', 'Equipos', 'equipo'], ['facturacion', 'Cuenta', 'usuario']];
  App.vistas.clientes = ruta => {
    const s = ruta.seccion;
    const cuerpo = s === 'nuevo' ? nuevo(ruta.id, ruta.query.equipo) : s === 'listo' ? listo(ruta.id) : s === 'pedidos' ? (ruta.id ? pedido(ruta.id) : pedidos())
      : s === 'equipos' ? (ruta.id ? equipo(ruta.id) : equipos()) : s === 'facturacion' ? facturacion() : inicio();
    const conBarra = s === 'nuevo' || s === 'listo';
    const activo = ['nuevo', 'listo'].includes(s) || !NAV.some(n => n[0] === s) ? '' : s;
    return `<div class="cliente${conBarra ? ' sin-nav' : ''}"><nav class="nav-cli" aria-label="Secciones del portal">${NAV.map(([k, t, i]) => `<a href="${BASE}${k ? '/' + k : ''}"${activo === k ? ' aria-current="page"' : ''}>${icono(i)}<span>${t}</span></a>`).join('')}</nav><div class="cli-main">${cuerpo}</div></div>`;
  };
})();
