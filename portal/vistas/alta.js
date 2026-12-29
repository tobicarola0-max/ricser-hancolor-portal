/* Coordinación: búsqueda rápida, alta de caso sin salir de la pantalla, cliente nuevo e importación desde Nexa. */
import { U } from '../util.js';
import { Store } from '../almacen.js';
import { App, UI } from '../ui.js';

(() => {
  const { esc } = U;
  const S = Store;
  const { $, icono, chip } = UI;
  const yo = () => App.actor();

  const b = { q: '', sel: 0, clienteId: '', contactoId: '', consultaId: '', tipo: 'visita', equipoId: '' };

  /* ---------- 1 · Buscar ---------- */
  function resultadosDe(q) {
    const t = U.clave(q), d = U.digitos(q), esTel = d.length >= 3 && /^[\d\s()+.-]+$/.test(q.trim());
    if (!t) return S.db.clientes.slice(0, 5).map(c => ({ tipo: 'cliente', c, contacto: S.contactosDe(c.id)[0] }));
    const res = [];
    S.db.clientes.forEach(c => {
      const contactos = S.contactosDe(c.id);
      const porTel = esTel ? contactos.find(p => U.digitos(p.telefono).includes(d)) : null;
      const porNombre = contactos.find(p => U.clave(p.nombre).includes(t));
      const porEmpresa = U.clave(c.nombre).includes(t) || S.razonesDe(c.id).some(r => U.clave(r.nombre).includes(t));
      if (porTel || porNombre || porEmpresa) res.push({ tipo: 'cliente', c, contacto: porTel || porNombre || contactos[0] });
    });
    if (!esTel) {
      S.db.equipos.filter(e => U.clave(e.serie).includes(t)).slice(0, 3).forEach(e => res.push({ tipo: 'cliente', c: S.cliente(e.clienteId), contacto: S.contacto(e.contactoId), equipo: e }));
      if (t.length >= 3) S.rastrear(q).slice(0, 4).forEach(caso => res.push({ tipo: 'caso', caso }));
    }
    return res.slice(0, 7);
  }
  function listaResultados() {
    const r = resultadosDe(b.q);
    b.sel = Math.min(b.sel, Math.max(0, r.length - 1));
    if (!r.length) return `<p class="nada">No encontramos "${esc(b.q)}".</p><button type="button" class="btn btn-p" data-accion="altaCliente">${icono('mas')}Crear cliente nuevo</button>`;
    return `<ul class="res" role="listbox" aria-label="Resultados">${r.map((x, i) => {
      if (x.tipo === 'caso') return `<li role="option" aria-selected="${i === b.sel}"><div><b class="mono">${x.caso.numero}</b><small>${esc(S.cliente(x.caso.clienteId).nombre)} · ${esc(S.titulo(x.caso))}</small></div><a class="btn btn-sm" href="/coordinacion/casos/${x.caso.numero}" data-accion="cerrarModal">Abrir caso</a></li>`;
      const abiertos = S.casosDe(x.c.id).filter(S.abierto).length;
      return `<li role="option" aria-selected="${i === b.sel}"><div><b>${esc(x.c.nombre)}</b><small>${x.contacto ? `${esc(x.contacto.nombre)} · <span class="mono">${esc(x.contacto.telefono)}</span>` : esc(x.c.localidad)}${x.equipo ? ` · ${esc(x.equipo.modelo)} <span class="mono">${esc(x.equipo.serie)}</span>` : ''}${abiertos ? ' · ' + U.plural(abiertos, 'caso abierto', 'casos abiertos') : ''}</small></div>
        <span class="acciones"><a class="btn-link" href="/coordinacion/clientes/${x.c.id}" data-accion="cerrarModal">Ver ficha</a><button type="button" class="btn btn-sm btn-p" data-accion="elegirCliente" data-i="${i}">Nuevo caso</button></span></li>`;
    }).join('')}</ul><button type="button" class="btn-link" data-accion="altaCliente">¿No está? Crear cliente nuevo</button>`;
  }
  const cuerpoBuscar = () => `<form data-form="buscarEnter" class="apilado"><label class="campo"><span>Teléfono, nombre, serie o número de caso</span><input type="search" id="q-global" value="${esc(b.q)}" data-entrada="qGlobal" autocomplete="off" autofocus placeholder="Ej.: 555-0118, Cuyo, CP25-25-0112"></label></form>
    <div id="res-global">${listaResultados()}</div><p class="ayuda teclas"><kbd>↑</kbd> <kbd>↓</kbd> para elegir, <kbd>Enter</kbd> para abrir el alta, <kbd>Esc</kbd> para salir.</p>`;
  function abrirBuscador() {
    Object.assign(b, { q: '', sel: 0, clienteId: '', contactoId: '', consultaId: '', equipoId: '' });
    UI.limpiar('alta');
    UI.modal({ titulo: 'Buscar cliente', ancho: 'ancho arriba', cuerpo: cuerpoBuscar });
  }
  App.acciones.buscar = () => { b.tipo = 'visita'; abrirBuscador(); };
  App.entradas.qGlobal = el => { b.q = el.value; b.sel = 0; $('#res-global').innerHTML = listaResultados(); };
  const elegir = i => {
    const x = resultadosDe(b.q)[i];
    if (!x) return;
    if (x.tipo === 'caso') { App.ir('/coordinacion/casos/' + x.caso.numero); return; }
    Object.assign(b, { clienteId: x.c.id, contactoId: x.contacto ? x.contacto.id : '', equipoId: x.equipo ? x.equipo.id : '' });
    abrirAlta();
  };
  App.acciones.elegirCliente = el => elegir(Number(el.dataset.i));
  App.formularios.buscarEnter = () => elegir(b.sel);
  document.addEventListener('keydown', e => {
    if (e.target.id !== 'q-global' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const n = resultadosDe(b.q).length;
    if (!n) return;
    b.sel = (b.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    $('#res-global').innerHTML = listaResultados();
  });

  /* ---------- 2 · Alta de caso ---------- */
  const borr = (k, def = '') => App.borradores['alta:' + k] ?? def;
  const entrada = (k, t, o = {}) => `<label class="campo"><span>${t}</span><input name="${k}" type="${o.type || 'text'}" value="${esc(borr(k, o.value || ''))}" data-borrador="alta:${k}" ${o.list ? `list="${o.list}"` : ''} placeholder="${esc(o.ph || '')}"></label>`;
  const area = (k, t) => `<label class="campo"><span>${t}</span><textarea name="${k}" rows="3" data-borrador="alta:${k}">${esc(borr(k))}</textarea></label>`;
  const sel = (k, t, lista, def) => `<label class="campo"><span>${t}</span><select name="${k}" data-borrador="alta:${k}">${UI.select(lista, borr(k, def))}</select></label>`;

  function cuerpoAlta() {
    const cl = S.cliente(b.clienteId), equipos = S.equiposDe(cl.id), contactos = S.contactosDe(cl.id), t = b.tipo;
    const sinEquipo = !equipos.length && t !== 'insumos';
    const tecnicos = [['', 'Asignar después'], ...S.tecnicos().sort((x, y) => Number(y.coordinadorId === cl.coordinadorId) - Number(x.coordinadorId === cl.coordinadorId)).map(x => [x.id, App.rotuloTecnico(x)])];
    const razones = S.razonesDe(cl.id);
    const factura = razones.length > 1 ? sel('razonId', 'Facturar a', [['', ['visita', 'insumos', 'taller'].includes(t) ? 'La del equipo o la principal' : 'La del equipo'], ...razones.map(r => [r.id, `${r.nombre}${r.principal ? ' (principal)' : ''}`])], '') : '';
    const equipoSel = sel('equipoId', t === 'insumos' ? 'Equipo (opcional)' : 'Equipo', [['', t === 'insumos' ? 'Sin equipo puntual' : 'Elegí el equipo'], ...equipos.map(e => [e.id, `${e.modelo} · ${e.serie} · ${e.direccion}, ${e.localidad}${S.tallerDe(e.id) ? ' · en el taller' : ''}`])], b.equipoId || (equipos.length === 1 ? equipos[0].id : ''));
    const especifico = {
      repuesto: () => `${entrada('pieza', 'Pieza', { list: 'piezas-alta', ph: 'Ej.: Damper' })}<datalist id="piezas-alta">${S.PIEZAS.map(p => `<option value="${esc(p)}">`).join('')}</datalist>${area('descripcion', 'Qué está pasando')}`,
      remoto: () => `${sel('subtipo', 'Tipo de soporte', S.SUBTIPOS.map(s => [s, s]), S.SUBTIPOS[1])}${area('descripcion', 'Detalle (opcional)')}<div class="grilla">${entrada('turno', 'Horario (opcional)', { type: 'datetime-local' })}${sel('tecnico', 'Técnico (opcional)', tecnicos, '')}</div>`,
      visita: () => `${UI.opciones('estadoEquipo', Object.entries(S.ESTADO_EQUIPO).map(([k, v]) => [k, v.nombre, 'Urgencia ' + v.prioridad, v.prioridad]), borr('estadoEquipo'), { leyenda: '¿Cómo está el equipo?', borrador: 'alta:estadoEquipo' })}${area('descripcion', 'Qué está pasando')}<div class="grilla">${sel('tecnico', 'Técnico (opcional)', tecnicos, '')}${entrada('turno', 'Fecha y hora (opcional)', { type: 'datetime-local' })}</div>`,
      insumos: () => `${UI.renglones('alta')}${area('descripcion', 'Observaciones (opcional)')}`,
      taller: () => `${area('descripcion', 'Qué falla tiene o qué hay que hacerle')}
        ${UI.casillas('accesorios', S.ACCESORIOS.map(x => [x, x]), { leyenda: 'Qué deja con el equipo', borrador: 'alta:acc' })}
        <div class="grilla">${entrada('otros', 'Otro accesorio (opcional)')}${entrada('trajo', 'Quién lo trae (si no es el contacto)')}</div>
        ${area('estadoFisico', 'Cómo llega: golpes, rayones, faltantes')}
        <div class="campo-foto"><p class="etiqueta">Fotos al ingresar</p><p class="ayuda">Evitan discusiones por golpes que ya tenía.</p>${UI.selector('alta_taller', { soloMedia: true })}</div>
        <div class="grilla">${entrada('ubicacion', 'Dónde queda', { list: 'ubic-alta', value: S.UBICACIONES[0] })}${sel('cobertura', 'Cobertura', [['', 'Según la garantía del equipo'], ['garantia', 'En garantía'], ['cargo', 'Con cargo']], '')}</div><datalist id="ubic-alta">${S.UBICACIONES.map(x => `<option value="${esc(x)}">`).join('')}</datalist>`,
    }[t]();
    return `<p class="alta-cliente"><span>${App.estrella(cl.id)}<b>${esc(cl.nombre)}</b> · ${esc(cl.localidad)} · coordina ${esc(S.nombreTecnico(cl.coordinadorId))}</span><button type="button" class="btn-link" data-accion="volverBuscar">Cambiar cliente</button></p>
      ${cl.nota ? `<p class="alerta t-info"><span>${esc(cl.nota)}</span></p>` : ''}
      <form data-form="altaCaso" class="apilado" data-atajo="enviar">
        ${UI.opciones('tipo', [['visita', 'Visita'], ['repuesto', 'Repuesto'], ['remoto', 'Remoto'], ['insumos', 'Insumos'], ['taller', 'Taller']], t, { leyenda: 'Tipo de pedido', cambio: 'altaTipo' })}
        <div class="grilla">${sel('contactoId', t === 'taller' ? 'A quién le avisamos' : 'Quién llama', contactos.map(p => [p.id, `${p.nombre} · ${p.telefono}`]), b.contactoId || (contactos[0] || {}).id)}
        ${sinEquipo ? '' : equipoSel}</div>
        ${sinEquipo ? `<fieldset><legend>Este cliente no tiene equipos: cargá el del caso</legend><div class="grilla">${entrada('eqModelo', 'Modelo')}${entrada('eqSerie', 'Número de serie')}${entrada('eqDireccion', 'Dirección')}${entrada('eqLocalidad', 'Localidad', { value: cl.localidad })}</div></fieldset>` : ''}
        ${especifico}
        ${factura}
        <p class="error" data-error role="alert"></p>
        <div class="fin"><small class="ayuda"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> crea el caso</small><button class="btn btn-p">Crear caso</button></div>
      </form>`;
  }
  function abrirAlta() { UI.modal({ titulo: b.tipo === 'taller' ? 'Ingreso al taller' : 'Alta rápida de caso', ancho: 'ancho arriba', cuerpo: cuerpoAlta }); }
  /* Desde la página del taller se busca el cliente; desde la ficha del equipo va directo al ingreso */
  App.acciones.ingresoTaller = el => {
    if (!el.dataset.cliente) { abrirBuscador(); b.tipo = 'taller'; return; }
    Object.assign(b, { q: '', sel: 0, clienteId: el.dataset.cliente, contactoId: '', equipoId: el.dataset.equipo || '', consultaId: '', tipo: 'taller' });
    UI.limpiar('alta');
    abrirAlta();
  };
  App.acciones.nuevoCaso = el => {
    if (b.tipo === 'taller') b.tipo = 'visita';
    Object.assign(b, { q: '', sel: 0, clienteId: el.dataset.cliente, contactoId: el.dataset.contacto || '', equipoId: el.dataset.equipo || '', consultaId: el.dataset.consulta || '' });
    UI.limpiar('alta');
    abrirAlta();
  };
  App.acciones.volverBuscar = () => { UI.limpiar('alta'); b.clienteId = ''; UI.modal({ titulo: 'Buscar cliente', ancho: 'ancho arriba', cuerpo: cuerpoBuscar }); };
  App.cambios.altaTipo = el => { b.tipo = el.value; UI.refrescarModal(); const r = document.querySelector(`#modal input[name="tipo"][value="${b.tipo}"]`); if (r) r.focus(); };

  App.formularios.altaCaso = async f => {
    const d = UI.datos(f), actor = yo();
    const nuevoEquipo = f.elements.eqModelo !== undefined;
    const prueba = Object.assign({}, d, { clienteId: b.clienteId, equipoId: nuevoEquipo ? 'pendiente' : d.equipoId, items: UI.filas('alta') });
    /* Si se pide turno al crear, se valida antes para no dejar un caso a medias */
    if (d.tipo === 'visita' && (!!d.tecnico !== !!d.turno)) return UI.fallo(f, 'Para asignar la visita completá técnico y fecha, o dejá los dos vacíos.');
    if (d.tipo === 'remoto' && d.tecnico && !d.turno) return UI.fallo(f, 'Para dejar un técnico asignado cargá también el horario.');
    if (S.turnoPasado(d.turno)) return UI.fallo(f, S.turnoPasado(d.turno));
    if (nuevoEquipo) {
      if (!d.eqModelo.trim() || !d.eqSerie.trim() || !d.eqDireccion.trim() || !d.eqLocalidad.trim()) return UI.fallo(f, 'Completá modelo, serie, dirección y localidad del equipo.');
      if (S.db.equipos.some(e => U.clave(e.serie) === U.clave(d.eqSerie))) return UI.fallo(f, 'Ya hay un equipo con ese número de serie.');
      if (d.tipo === 'repuesto' && !String(d.pieza || '').trim()) return UI.fallo(f, 'Indicá qué pieza es.');
      if (d.tipo === 'visita' && !d.estadoEquipo) return UI.fallo(f, 'Indicá en qué estado está el equipo: define la urgencia.');
      if (d.tipo !== 'remoto' && !String(d.descripcion || '').trim()) return UI.fallo(f, 'Contanos qué está pasando.');
      const r = await S.agregarEquipo(b.clienteId, { modelo: d.eqModelo, serie: d.eqSerie, direccion: d.eqDireccion, localidad: d.eqLocalidad, contactoId: d.contactoId }, actor);
      if (r.error) return UI.fallo(f, r.error);
      prueba.equipoId = r.equipo.id;
    }
    const taller = d.tipo === 'taller';
    if (taller) Object.assign(prueba, { accesorios: new FormData(f).getAll('accesorios'), archivos: App.archivos.alta_taller || [] });
    const r = await S.crearCaso(Object.assign(prueba, { canal: taller ? 'taller' : 'telefono', fueraDeHorario: false }), actor);
    if (r.error) return UI.fallo(f, r.error);
    const n = r.caso.numero;
    /* El caso ya existe: si el turno no se pudo guardar, se avisa y se resuelve desde el caso */
    const turno = d.tipo === 'visita' && d.tecnico && d.turno ? await S.asignarVisita(n, d.tecnico, d.turno, actor) : d.tipo === 'remoto' && d.turno ? await S.agendarRemoto(n, d.turno, d.tecnico, actor) : {};
    if (turno.error) UI.toast(`${n} se creó, pero falta el turno: ${turno.error}`, { ms: 9000 });
    /* Si el alta salió de una consulta en cola, la consulta queda respondida y enlazada */
    if (b.consultaId) { await S.atenderConsulta(b.consultaId, `Abrimos el caso ${n} para resolverlo.`, actor); b.consultaId = ''; }
    UI.limpiar('alta');
    UI.cerrarModal();
    /* Al ingresar un equipo lo que sigue es imprimir el comprobante y avisar: va directo al caso */
    if (taller) { App.ir('/coordinacion/casos/' + n); UI.toast(`Equipo ingresado: ${n}`, { tono: 'ok' }); return; }
    UI.toast(`${n} creado`, { href: '/coordinacion/casos/' + n, enlace: 'Ver caso', ms: 8000, tono: 'ok' });
    App.pintar();
  };

  /* ---------- Cliente nuevo ---------- */
  function abrirCliente() {
    const q = b.q.trim(), tel = /^[\d\s()+.-]+$/.test(q) ? q : '';
    UI.limpiar('alta');
    UI.modal({ titulo: 'Cliente nuevo', cuerpo: () => `<form data-form="altaCliente" class="apilado">
      ${entrada('nombre', 'Empresa', { value: tel ? '' : q })}${entrada('contacto', 'Quién llama')}${entrada('telefono', 'Teléfono', { type: 'tel', value: tel })}${entrada('localidad', 'Localidad')}${entrada('mail', 'Mail (opcional)', { type: 'email' })}
      ${entrada('cuit', 'CUIT (opcional)', { ph: '30-00000000-0' })}${sel('clasificacion', 'Clasificación', [['normal', 'Normal'], ['prioridad', 'Prioridad']], 'normal')}
      <p class="ayuda">Si el CUIT ya es de otro cliente, te avisamos para no duplicarlo. Otras razones sociales y los equipos se suman después en la ficha.</p><p class="error" data-error role="alert"></p><button class="btn btn-p">Crear y cargar el caso</button></form>` });
  }
  App.acciones.altaCliente = abrirCliente;
  App.acciones.clienteNuevo = () => { b.q = ''; abrirCliente(); };
  App.formularios.altaCliente = async f => {
    const r = await S.crearCliente(UI.datos(f), yo());
    if (r.error) return UI.fallo(f, r.error);
    Object.assign(b, { clienteId: r.cliente.id, contactoId: r.contacto.id, equipoId: '' });
    UI.limpiar('alta');
    UI.toast(`Cliente ${r.cliente.nombre} creado`);
    abrirAlta();
    App.pintar();
  };

  /* ---------- Importación desde Nexa (Excel o CSV) ---------- */
  const COLUMNAS = ['cliente', 'razon_social', 'cuit', 'contacto', 'telefono', 'mail', 'equipo_modelo', 'serie', 'lote', 'direccion', 'localidad', 'fecha_instalacion', 'garantia_hasta'];
  const NECESARIAS = ['cliente', 'cuit', 'equipo_modelo', 'serie', 'direccion', 'localidad'];
  /* Cada sistema escribe los títulos a su manera: se reconocen por parecido. TODO: ajustar con un archivo real de Nexa */
  const TITULOS = {
    cliente: ['cliente', 'empresa', 'nombre', 'nombre de fantasia', 'nombre fantasia', 'denominacion'], razon_social: ['razon social', 'razon'], cuit: ['cuit', 'cuit cuil', 'nro cuit', 'cuit nro', 'documento'],
    contacto: ['contacto', 'persona de contacto', 'nombre contacto', 'responsable'], telefono: ['telefono', 'tel', 'celular', 'whatsapp', 'movil'], mail: ['mail', 'email', 'e mail', 'correo', 'correo electronico'],
    equipo_modelo: ['equipo modelo', 'equipo', 'modelo', 'producto', 'maquina', 'articulo'], serie: ['serie', 'n serie', 'nro serie', 'numero de serie', 'numero serie', 'nro de serie', 'serial'], lote: ['lote', 'nro lote', 'partida'],
    direccion: ['direccion', 'domicilio', 'direccion equipo', 'direccion instalacion', 'calle'], localidad: ['localidad', 'ciudad'], fecha_instalacion: ['fecha instalacion', 'fecha de instalacion', 'instalacion', 'instalado'],
    garantia_hasta: ['garantia hasta', 'garantia', 'vencimiento garantia', 'fin garantia', 'vence garantia'],
  };
  const simple = v => U.norm(v).replace(/[^a-z0-9]+/g, ' ').trim();
  const columnaDe = v => COLUMNAS.find(c => TITULOS[c].includes(simple(v))) || '';
  /* Excel entrega números y fechas como tales: acá todo pasa a texto, sin perder ceros ni correr el día */
  const celda = v => (v == null ? '' : v instanceof Date ? `${U.pad(v.getUTCDate())}/${U.pad(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}` : typeof v === 'number' && Number.isInteger(v) ? v.toFixed(0) : String(v)).trim();
  /* Busca la fila de títulos (puede haber un encabezado arriba) y ordena las columnas como las espera el portal */
  function ordenarFilas(filas) {
    const limpias = filas.map(f => f.map(celda)), i = limpias.slice(0, 15).findIndex(f => new Set(f.map(columnaDe).filter(Boolean)).size >= 4);
    if (i < 0) return { error: 'No encontramos los títulos de las columnas. Usá la plantilla o revisá que la primera fila tenga: cliente, CUIT, modelo, serie, dirección y localidad.' };
    const cab = limpias[i].map(columnaDe), faltan = NECESARIAS.filter(c => !cab.includes(c));
    if (faltan.length) return { error: `Al archivo le faltan columnas: ${faltan.map(c => c.replace(/_/g, ' ')).join(', ')}.` };
    const datos = limpias.slice(i + 1).map((f, k) => ({ fila: i + k + 2, celdas: COLUMNAS.map(c => (cab.includes(c) ? f[cab.indexOf(c)] || '' : '')) })).filter(x => x.celdas.some(Boolean));
    return datos.length ? { datos } : { error: 'El archivo no tiene filas para importar.' };
  }
  const PLANTILLA = [['Gráfica Pampa', 'Gráfica Pampa S.R.L.', '30-00000061-0', 'Lucas Herrera', '2954 555-0190', 'lucas@ejemplo.com', 'DTF Textil 4 cabezales', 'DT40-25-0610', 'L2025-09', 'Av. Spinetto 450', 'Santa Rosa', '12/09/2025', '12/09/2027']];
  const imp = { filas: null, archivo: '', error: '' };

  function leerCSV(texto) {
    const t = texto.replace(/^﻿/, ''), primera = t.split(/\r?\n/)[0] || '';
    const sep = (primera.match(/;/g) || []).length >= (primera.match(/,/g) || []).length ? ';' : ',';
    const filas = [[]];
    let campo = '', comillas = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (comillas) { if (c === '"' && t[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') comillas = false; else campo += c; }
      else if (c === '"') comillas = true;
      else if (c === sep) { filas[filas.length - 1].push(campo); campo = ''; }
      else if (c === '\n') { filas[filas.length - 1].push(campo.replace(/\r$/, '')); campo = ''; filas.push([]); }
      else campo += c;
    }
    filas[filas.length - 1].push(campo);
    return filas.filter(f => f.some(x => x.trim()));
  }
  /* Devuelve AAAA-MM-DD, '' si está vacía o null si no es una fecha real */
  function aISO(s) {
    const v = s.trim();
    if (!v) return '';
    let m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/), y, mes, d;
    if (m) [d, mes, y] = [+m[1], +m[2], +m[3]];
    else if ((m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/))) [y, mes, d] = [+m[1], +m[2], +m[3]];
    else return null;
    const f = new Date(Date.UTC(y, mes - 1, d));
    return f.getUTCMonth() === mes - 1 && f.getUTCDate() === d ? `${y}-${U.pad(mes)}-${U.pad(d)}` : null;
  }
  function validar(datos) {
    const vistas = new Set(S.db.equipos.map(e => U.clave(e.serie))), cuits = new Map(S.db.razones.map(r => [U.digitos(r.cuit), S.cliente(r.clienteId).nombre]));
    return datos.map(({ fila, celdas }) => {
      const f = Object.fromEntries(COLUMNAS.map((c, i) => [c, celdas[i]])), errores = [], avisos = [];
      if (!f.razon_social) f.razon_social = f.cliente;
      if (U.digitos(f.cuit).length === 11) { const d = U.digitos(f.cuit); f.cuit = `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`; }
      NECESARIAS.forEach(k => { if (!f[k]) errores.push(`Falta ${k.replace(/_/g, ' ')}`); });
      if (f.cuit && U.digitos(f.cuit).length !== 11) errores.push('El CUIT no tiene 11 números');
      const dueno = cuits.get(U.digitos(f.cuit));
      if (f.cuit && dueno && U.clave(dueno) !== U.clave(f.cliente)) errores.push(`Ese CUIT ya es de ${dueno}`);
      if (f.cuit && !dueno) cuits.set(U.digitos(f.cuit), f.cliente);
      if (f.contacto && U.digitos(f.telefono).length < 8) errores.push('Falta el teléfono del contacto');
      f.instalado = aISO(f.fecha_instalacion); f.garantia = aISO(f.garantia_hasta);
      if (f.instalado === null) errores.push('Fecha de instalación inválida');
      if (f.garantia === null) errores.push('Fecha de garantía inválida');
      if (f.serie) { if (vistas.has(U.clave(f.serie))) errores.push('Número de serie repetido'); vistas.add(U.clave(f.serie)); }
      if (S.db.clientes.some(c => U.clave(c.nombre) === U.clave(f.cliente))) avisos.push('El cliente ya existe: se le suma el equipo');
      if (!f.contacto) avisos.push('Sin contacto: cargalo después en la ficha');
      return { fila, f, errores, avisos };
    });
  }
  function cuerpoImportar() {
    if (!imp.filas) return `<div class="apilado"><p>Elegí el Excel (.xlsx) que exportás de Nexa o completá la plantilla. Primero vas a ver una vista previa: no se guarda nada hasta que confirmes.</p>
      <div class="acciones izq"><label class="btn btn-p">Elegir el Excel<input class="oculto" type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-cambio="archivoImportar"></label><button type="button" class="btn" data-accion="plantilla">Descargar la plantilla</button></div>
      <p class="error" role="alert">${esc(imp.error)}</p><p class="ayuda">Cada fila es un equipo. Columnas necesarias: ${NECESARIAS.map(c => c.replace(/_/g, ' ')).join(', ')}. Opcionales: ${COLUMNAS.filter(c => !NECESARIAS.includes(c)).map(c => c.replace(/_/g, ' ')).join(', ')}.</p></div>`;
    const validas = imp.filas.filter(x => !x.errores.length), malas = imp.filas.length - validas.length;
    return `<p><b>${esc(imp.archivo)}</b> · ${U.plural(imp.filas.length, 'fila', 'filas')}: <span class="mono">${validas.length}</span> para importar, <span class="mono">${malas}</span> con errores.</p>
      <div class="tabla-w previa"><table class="tabla"><thead><tr><th>Fila</th><th>Resultado</th><th>Cliente</th><th>CUIT</th><th>Equipo</th><th>Serie</th><th>Localidad</th></tr></thead><tbody>${imp.filas.map(x => `<tr class="${x.errores.length ? 'mal' : ''}"><td class="mono">${x.fila}</td><td>${x.errores.length ? chip('Error', 'peligro') : x.avisos.length ? chip('Con aviso', 'aviso') : chip('Lista', 'ok')}<small>${esc(x.errores.concat(x.errores.length ? [] : x.avisos).join('. '))}</small></td><td>${esc(x.f.cliente)}</td><td class="mono">${esc(x.f.cuit)}</td><td>${esc(x.f.equipo_modelo)}</td><td class="mono">${esc(x.f.serie)}</td><td>${esc(x.f.localidad)}</td></tr>`).join('')}</tbody></table></div>
      <div class="fin"><button type="button" class="btn" data-accion="otroArchivo">Elegir otro archivo</button><button type="button" class="btn btn-p" data-accion="confirmarImportar"${validas.length ? '' : ' disabled'}>Importar ${U.plural(validas.length, 'fila válida', 'filas válidas')}</button></div><p class="error" role="alert">${esc(imp.error)}</p>`;
  }
  const previa = (nombre, datos) => { imp.archivo = nombre; imp.filas = validar(datos); imp.error = ''; UI.refrescarModal(); };
  App.acciones.importar = () => { Object.assign(imp, { filas: null, error: '' }); UI.modal({ titulo: 'Importar desde Nexa', ancho: 'muy-ancho', cuerpo: cuerpoImportar }); };
  App.acciones.otroArchivo = () => { Object.assign(imp, { filas: null, error: '' }); UI.refrescarModal(); };
  App.acciones.plantilla = async () => {
    const { default: escribir } = await import('write-excel-file/browser');
    const titulos = COLUMNAS.map(c => ({ value: c.replace(/_/g, ' '), fontWeight: 'bold' }));
    await escribir([titulos, ...PLANTILLA.map(f => f.map(v => ({ value: v, type: String })))], { columns: COLUMNAS.map(() => ({ width: 22 })) }).toFile('plantilla-clientes-y-equipos.xlsx');
  };
  App.cambios.archivoImportar = async el => {
    const f = el.files[0];
    if (!f) return;
    const fallar = m => { imp.error = m; imp.filas = null; UI.refrescarModal(); };
    if (f.size > 5e6) return fallar('El archivo supera los 5 MB: dividilo en partes.');
    let filas;
    try {
      if (/\.csv$/i.test(f.name)) filas = leerCSV(await f.text());
      else if (/\.xlsx$/i.test(f.name)) {
        const { readSheet } = await import('read-excel-file/browser');
        filas = await readSheet(f);
      } else return fallar('Elegí un archivo de Excel (.xlsx) o CSV. Si es un .xls viejo: en Excel, Archivo → Guardar como → Libro de Excel.');
    } catch { return fallar('No pudimos leer el archivo. Abrilo en Excel, guardalo de nuevo como .xlsx y probá otra vez.'); }
    const r = ordenarFilas(filas);
    if (r.error) return fallar(r.error);
    previa(f.name, r.datos);
  };
  App.acciones.confirmarImportar = async () => {
    const r = await S.importar(imp.filas.filter(x => !x.errores.length).map(x => x.f), yo());
    if (r.error) { imp.error = r.error; UI.refrescarModal(); return; }
    UI.cerrarModal();
    UI.toast(`Importados ${U.plural(r.clientes, 'cliente nuevo', 'clientes nuevos')} y ${U.plural(r.equipos, 'equipo', 'equipos')}`, { tono: 'ok' });
  };
})();
