/* Administrador General: supervisión (mirar sin tocar) y cuentas de acceso. */
import { U } from '../util.js';
import { Store, Sesion } from '../almacen.js';
import { App, UI } from '../ui.js';
import { Recorrido } from '../recorrido.js';

(() => {
  const { esc, fechaHora } = U;
  const S = Store;
  const { $, icono, chip, estado, prioridad, kv, vacio } = UI;
  const BASE = '/admin';
  const nombre = id => (S.usuario(id) || {}).nombre || '—';
  const linkCaso = n => `<a class="caso mono" href="${BASE}/casos/${n}">${n}</a>`;

  /* ---------- Cómo está todo hoy ---------- */
  let quien = '', buscado = '';
  function supervision() {
    const abiertos = S.db.casos.filter(S.abierto), alertas = S.recordatorios(), cola = S.colaFueraDeHorario();
    const dato = (n, t, alerta) => `<div class="dato${alerta && n ? ' dato-alerta' : ''}"><b class="mono">${n}</b><span>${t}</span></div>`;
    const carga = S.coordinadores().map(u => {
      const l = abiertos.filter(c => c.coordinadorId === u.id);
      return { celdas: [`<b>${esc(u.nombre)}</b>`, `<span class="mono">${l.length}</span>`, `<span class="mono">${l.filter(c => S.grupo(c) === 'atender').length}</span>`, `<span class="mono">${l.filter(S.esPrioridad).length}</span>`, `<span class="mono">${alertas.filter(r => S.caso(r.casoId).coordinadorId === u.id).length}</span>`, `<span class="mono">${S.enTaller().filter(c => c.coordinadorId === u.id).length}</span>`] };
    });
    return App.cabeceraPagina('Supervisión', 'Cómo está el servicio técnico ahora. Acá se mira: los cambios los hace Coordinación.') +
      `<div class="datos taller-n">${dato(abiertos.length, 'casos abiertos')}${dato(abiertos.filter(c => S.grupo(c) === 'atender').length, 'para atender')}${dato(alertas.length, 'con recordatorio vencido', true)}${dato(cola.length, 'llegaron fuera de horario')}</div>` +
      App.seccionHTML('Carga por coordinador', App.tablaHTML(['Coordinador', 'Abiertos', 'Para atender', 'De clientes prioridad', 'Recordatorios', 'En el taller'], carga)) +
      App.seccionHTML('Lo que está demorado', alertas.length ? App.tablaHTML(['Qué pasa', 'Caso', 'Cliente', 'Coordina', 'Desde'], alertas.map(r => { const c = S.caso(r.casoId); return { href: `${BASE}/casos/${c.numero}`, celdas: [`<b>${esc(r.titulo)}</b>`, linkCaso(c.numero), `${App.estrella(c.clienteId)}${esc(S.cliente(c.clienteId).nombre)}`, esc(nombre(c.coordinadorId)), esc(U.hace(r.desde))] }; })) : `<p class="alerta t-ok">${icono('ok')}<span>No hay nada demorado.</span></p>`) +
      App.seccionHTML('Casos abiertos', `<div class="filtros"><label class="campo crece"><span>Buscar</span><input type="search" id="q-sup" value="${esc(buscado)}" data-entrada="supervisar" placeholder="Caso, cliente, pieza o técnico"></label><label class="campo"><span>Coordinador</span><select data-cambio="supervisarA">${UI.select([['', 'Todos'], ...S.coordinadores().map(u => [u.id, u.nombre])], quien)}</select></label></div><div id="res-sup">${casos()}</div>`);
  }
  const casos = () => {
    const q = U.clave(buscado);
    const l = S.db.casos.filter(c => S.abierto(c) && (!quien || c.coordinadorId === quien) && (!q || [c.numero, S.cliente(c.clienteId).nombre, c.pieza, S.nombreTecnico(c.tecnicoId)].some(v => U.clave(v).includes(q)))).sort(S.porImportancia);
    return App.tablaHTML(['Caso', 'Cliente', 'Qué es', 'Estado', 'Urgencia', 'Coordina', 'Técnico', 'Abierto'], l.map(c => ({ href: `${BASE}/casos/${c.numero}`, celdas: [linkCaso(c.numero), `${App.estrella(c.clienteId)}${esc(S.cliente(c.clienteId).nombre)}`, `${esc(S.TIPOS[c.tipo].corto)}<small>${esc(S.titulo(c))}</small>`, estado(c), prioridad(c.prioridad), esc(nombre(c.coordinadorId)), esc(S.nombreTecnico(c.tecnicoId)) || '—', esc(U.hace(c.creado))] })), { vacio: 'Ningún caso coincide.' });
  };
  App.entradas.supervisar = el => { buscado = el.value; $('#res-sup').innerHTML = casos(); };
  App.cambios.supervisarA = el => { quien = el.value; App.pintar(); };

  function caso(numero) {
    const c = S.caso(numero);
    if (!c) return vacio('No encontramos ese caso.', `<a class="btn" href="${BASE}/supervision">Volver a Supervisión</a>`);
    S.traerHistorial('caso', c.numero);
    const e = S.equipo(c.equipoId), registro = S.auditoria(a => a.casoId === c.id);
    const hilo = (canal, titulo) => { const l = c.mensajes.filter(m => m.canal === canal); return l.length ? App.seccionHTML(titulo, UI.hilo(l, { propio: 'Coordinación' })) : ''; };
    return `<a class="volver" href="${BASE}/supervision">${icono('volver')}Supervisión</a>` +
      App.cabeceraPagina(`<span class="mono">${c.numero}</span>`, `${esc(S.TIPOS[c.tipo].nombre)} · ${esc(S.titulo(c))} · ${App.estrella(c.clienteId)}${esc(S.cliente(c.clienteId).nombre)}`, estado(c)) +
      Recorrido.panel(S.recorridoInterno(c)) +
      App.seccionHTML('Datos', kv([['Coordina', esc(nombre(c.coordinadorId))], ['Técnico', esc(S.nombreTecnico(c.tecnicoId))], ['Entró', `${fechaHora(c.creado)} · ${esc(c.creadoPor)}`], ['Urgencia', prioridad(c.prioridad)], e && ['Equipo', `${esc(e.modelo)} <span class="mono">${esc(e.serie)}</span>`], c.fabrica && ['HanColor', esc({ pendiente: 'Sin respuesta', aprobada: 'Aprobada', rechazada: 'Rechazada' }[c.fabrica.resolucion])], ['Costo y precio', `<span class="mono">${U.usd(c.costos.costo)} · ${U.usd(c.costos.precio)}</span>`], c.cerrado && ['Cerrado', fechaHora(c.cerrado)]]) + (c.descripcion ? `<p class="descripcion">${esc(c.descripcion)}</p>` : '') + (c.resolucion ? `<p class="alerta t-ok">${icono('ok')}<span>${esc(c.resolucion)}</span></p>` : '')) +
      hilo('cliente', 'Con el cliente') + hilo('interno', 'Notas internas') + hilo('fabrica', 'Con HanColor') +
      (c.adjuntos.length ? App.seccionHTML('Archivos', UI.adjuntos(c.adjuntos)) : '') +
      App.seccionHTML('Historial del caso', `<ol class="registro">${registro.map(a => `<li><time class="mono">${U.fechaHoraSeg(a.fecha)}</time><p><b>${esc(a.quien)}</b> <span>${esc(a.rol)}</span> · ${esc(a.accion)}</p><small>${esc(a.detalle)}</small></li>`).join('')}</ol>`, `<span class="solo">${icono('candado')}No se puede borrar</span>`);
  }

  let qHist = '', tope = 100;
  const registros = () => {
    const q = U.clave(qHist), l = S.auditoria(a => !q || [a.quien, a.accion, a.detalle, a.casoId, a.rol].some(v => v && U.clave(v).includes(q)));
    return App.tablaHTML(['Fecha y hora', 'Quién', 'Qué hizo', 'Detalle', 'Caso'], l.slice(0, tope).map(a => ({ celdas: [`<span class="mono">${U.fechaHoraSeg(a.fecha)}</span>`, `${esc(a.quien)}<small>${esc(a.rol)}</small>`, esc(a.accion), `<span class="det">${esc(a.detalle)}</span>`, a.casoId ? linkCaso(a.casoId) : '—'] })), { vacio: 'Sin registros.' }) + (l.length > tope ? '<button type="button" class="btn" data-accion="masRegistros">Ver más</button>' : '');
  };
  const historial = () => App.cabeceraPagina('Historial', 'Quién, qué hizo y cuándo. Solo se agrega: no se edita ni se borra.') +
    `<div class="filtros"><label class="campo crece"><span>Buscar</span><input type="search" id="q-reg" value="${esc(qHist)}" data-entrada="registros" placeholder="Persona, acción o caso"></label></div><div id="res-reg">${registros()}</div>`;
  App.entradas.registros = el => { qHist = el.value; tope = 100; $('#res-reg').innerHTML = registros(); };
  App.acciones.masRegistros = () => { tope += 200; $('#res-reg').innerHTML = registros(); };

  /* ---------- Cuentas ---------- */
  const ROL = { Administrador: ['admin_general', 'Administrador General'], 'Coordinación': ['coordinacion', 'Coordinación'], 'Técnico': ['tecnico', 'Técnicos'], 'Fábrica': ['fabrica', 'HanColor'], Cliente: ['cliente', 'Clientes'] };
  function usuarios() {
    const grupos = Object.entries(ROL).map(([rol, [, titulo]]) => {
      const l = S.db.usuarios.filter(u => u.rol === rol).sort((a, b) => Number(b.activo) - Number(a.activo) || a.nombre.localeCompare(b.nombre));
      if (!l.length) return '';
      const extra = rol === 'Técnico' ? 'Depende de' : rol === 'Cliente' ? 'Empresa' : 'Puesto';
      return App.seccionHTML(titulo, App.tablaHTML(['Nombre', 'Mail', extra, 'Acceso', ''], l.map(u => ({ clase: u.activo ? '' : 'apagada', celdas: [
        `<b>${esc(u.nombre)}</b>${u.id === Sesion.id ? ' <small>vos</small>' : u.zona ? `<small>${esc(u.zona)}</small>` : ''}`, esc(u.mail) || '—',
        rol === 'Técnico' ? `<label class="oculto" for="co-${u.id}">Coordinador de ${esc(u.nombre)}</label><select id="co-${u.id}" data-cambio="dependeDe" data-id="${u.id}">${UI.select(S.coordinadores().map(c => [c.id, c.nombre]), u.coordinadorId)}</select>` : rol === 'Cliente' ? `${App.estrella(u.empresaId)}${esc((S.cliente(u.empresaId) || {}).nombre || '—')}` : esc(u.puesto) || '—',
        chip(u.activo ? 'Activa' : 'Desactivada', u.activo ? 'ok' : 'neutro'),
        `<span class="acciones"><button type="button" class="btn btn-sm" data-accion="cuentaEditar" data-id="${u.id}">Editar</button>${u.activo ? `<button type="button" class="btn btn-sm" data-accion="cuentaEnlace" data-id="${u.id}">Enlace para la clave</button>` : ''}${u.id === Sesion.id ? '' : `<button type="button" class="btn-link" data-accion="cuentaActiva" data-id="${u.id}" data-v="${u.activo ? '' : 1}">${u.activo ? 'Desactivar' : 'Activar'}</button>`}</span>`] }))));
    }).join('');
    return App.cabeceraPagina('Usuarios', 'Cada persona entra con su propia cuenta y elige su clave. Las cuentas no se borran: se desactivan y el historial queda.', `<button type="button" class="btn btn-p" data-accion="cuentaNueva">${icono('mas')}Crear una cuenta</button>`) + grupos;
  }
  const campo = (n, t, o = {}) => `<label class="campo"><span>${t}</span><input name="${n}" type="${o.type || 'text'}" value="${esc(o.value || '')}" data-borrador="cu:${n}" placeholder="${esc(o.ph || '')}" autocomplete="off"></label>`;
  const sel = (n, t, l, v, cambio) => `<label class="campo"><span>${t}</span><select name="${n}" data-borrador="cu:${n}"${cambio ? ` data-cambio="${cambio}"` : ''}>${UI.select(l, v)}</select></label>`;
  function cuerpoNueva() {
    const B = App.borradores, rol = B['cu:rol'] || 'tecnico', hay = S.db.clientes.length > 0;
    const empresa = rol !== 'cliente' ? '' : hay ? B['cu:empresaId'] || '' : 'nueva', nueva = empresa === 'nueva';
    const libres = empresa && !nueva ? S.contactosDe(empresa).filter(p => !p.cuentaId) : [], elegido = (!nueva && S.contacto(B['cu:contactoId'] || '')) || {};
    const coordinadores = [['', 'Elegí el coordinador'], ...S.coordinadores().map(c => [c.id, c.nombre])];
    const empresas = [['', 'Elegí la empresa'], ['nueva', '+ Cargar una empresa nueva'], ...S.db.clientes.slice().sort((a, b) => a.nombre.localeCompare(b.nombre)).map(c => [c.id, c.nombre])];
    return `<form data-form="cuentaNueva" class="apilado">${UI.opciones('rol', [['tecnico', 'Técnico'], ['cliente', 'Cliente'], ['coordinacion', 'Coordinación'], ['fabrica', 'HanColor'], ['admin_general', 'Administrador General']], rol, { leyenda: 'Qué va a ser', borrador: 'cu:rol', cambio: 'cuentaRefrescar' })}
      ${rol !== 'cliente' ? '' : hay ? sel('empresaId', 'Empresa', empresas, empresa, 'cuentaRefrescar') : '<input type="hidden" name="empresaId" value="nueva">'}
      ${nueva ? `<fieldset class="empresa-nueva"><legend>Empresa nueva</legend>${campo('empresaNombre', 'Nombre de la empresa')}<div class="grilla">${campo('localidad', 'Localidad')}${campo('cuit', 'CUIT (opcional)', { ph: '30-00000000-0' })}</div>${sel('coordinadorId', 'Quién la atiende', coordinadores, '')}</fieldset><p class="rotulo-form">Quién va a ingresar</p>` : ''}
      ${libres.length ? sel('contactoId', 'Es uno de sus contactos', [['', 'No, es otra persona'], ...libres.map(p => [p.id, `${p.nombre} · ${p.puesto}`])], '', 'cuentaContacto') : ''}
      ${campo('nombre', 'Nombre y apellido', { value: elegido.nombre })}${campo('correo', 'Mail con el que ingresa', { type: 'email', value: elegido.mail })}${campo('telefono', 'WhatsApp', { type: 'tel', value: elegido.telefono })}
      ${rol === 'tecnico' ? sel('coordinadorId', 'Depende de', coordinadores, '') + campo('zona', 'Zona') : campo('puesto', 'Puesto (opcional)', { value: elegido.puesto })}
      <p class="error" data-error role="alert"></p><button class="btn btn-p">${nueva ? 'Cargar la empresa y crear la cuenta' : 'Crear la cuenta'}</button></form>`;
  }
  App.acciones.cuentaNueva = () => { UI.limpiar('cu'); UI.modal({ titulo: 'Cuenta nueva', cuerpo: cuerpoNueva }); };
  App.cambios.cuentaRefrescar = () => UI.refrescarModal();
  App.cambios.cuentaContacto = () => { ['nombre', 'correo', 'telefono', 'puesto'].forEach(k => delete App.borradores['cu:' + k]); UI.refrescarModal(); };
  const mostrarEnlace = (u, enlace) => {
    const texto = `Hola ${u.nombre.split(' ')[0]}, ya podés entrar al portal de servicio técnico de Ricser.\nElegí tu clave acá: ${enlace}\nDespués ingresás con tu mail: ${u.mail || u.correo}`;
    UI.modal({ titulo: `Enlace para ${u.nombre}`, cuerpo: () => `<div class="apilado"><p>Mandale este enlace: al abrirlo elige su clave y entra. Sirve una sola vez y vence en poco tiempo; si se vence, hacés otro desde acá.</p>
      <pre class="msg-previa">${esc(texto)}</pre><div class="fin"><button type="button" class="btn" data-accion="copiar" data-texto="${esc(texto)}">${icono('copiar')}Copiar</button><a class="btn btn-wa btn-p" href="${esc(U.waLink(U.digitos(u.telefono).length >= 8 ? u.telefono : '', texto))}" target="_blank" rel="noopener">${icono('whatsapp')}Mandar por WhatsApp</a></div></div>` });
  };
  App.formularios.cuentaNueva = async f => {
    const d = UI.datos(f);
    let empresa = '';
    if (d.rol === 'cliente' && d.empresaId === 'nueva') {
      /* Se revisa antes lo de la persona, para no cargar la empresa y que después falle la cuenta */
      if (!String(d.empresaNombre).trim()) return UI.fallo(f, 'Poné el nombre de la empresa.');
      if (!d.coordinadorId) return UI.fallo(f, 'Elegí quién atiende a la empresa.');
      if (String(d.nombre).trim().length < 2) return UI.fallo(f, 'Escribí el nombre y apellido de la persona.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(d.correo).trim())) return UI.fallo(f, 'Escribí un mail válido: es con lo que va a ingresar.');
      if (S.db.usuarios.some(u => u.mail === String(d.correo).trim().toLowerCase())) return UI.fallo(f, 'Ya hay una cuenta con ese mail.');
      if (U.digitos(d.telefono).length < 8) return UI.fallo(f, 'Escribí el WhatsApp de la persona, con al menos 8 números.');
      const e = await S.crearCliente({ nombre: d.empresaNombre, localidad: d.localidad, cuit: d.cuit, coordinadorId: d.coordinadorId, contacto: d.nombre, telefono: d.telefono, mail: String(d.correo).trim().toLowerCase() }, null);
      if (e.error) return UI.fallo(f, e.error);
      empresa = e.cliente.nombre;
      Object.assign(d, { empresaId: e.cliente.id, contactoId: e.contacto.id });
      Object.assign(App.borradores, { 'cu:empresaId': d.empresaId, 'cu:contactoId': d.contactoId });
    }
    const r = await S.cuentas('crear', '', d);
    if (r.error && empresa) { UI.refrescarModal(); return UI.fallo(document.querySelector('#modal form'), `La empresa ${empresa} ya quedó cargada, pero la cuenta no se creó: ${r.error}`); }
    if (r.error) return UI.fallo(f, r.error);
    UI.limpiar('cu');
    if (empresa) UI.toast(`Empresa ${empresa} cargada`);
    mostrarEnlace(Object.assign(d, { mail: d.correo.trim().toLowerCase() }), r.enlace);
  };
  App.acciones.cuentaEnlace = async el => { const u = S.usuario(el.dataset.id), r = await S.cuentas('enlace', u.id); if (r.error) UI.toast(r.error); else mostrarEnlace(u, r.enlace); };
  App.acciones.cuentaActiva = async el => { const r = await S.cuentas('cambiar', el.dataset.id, { activo: !!el.dataset.v }); UI.toast(r.error || (el.dataset.v ? 'Cuenta activada' : 'Cuenta desactivada: ya no puede entrar'), { ms: r.error ? 7000 : 4500 }); };
  App.cambios.dependeDe = async el => { const r = await S.cuentas('cambiar', el.dataset.id, { coordinadorId: el.value }); UI.toast(r.error || `${nombre(el.dataset.id)} ahora depende de ${nombre(el.value)}`); if (r.error) App.pintar(); };
  App.acciones.cuentaEditar = el => {
    const u = S.usuario(el.dataset.id);
    UI.limpiar('cu');
    UI.modal({ titulo: `Editar a ${u.nombre}`, cuerpo: () => `<form data-form="cuentaEditar" data-id="${u.id}" class="apilado">${campo('nombre', 'Nombre y apellido', { value: u.nombre })}${campo('correo', 'Mail con el que ingresa', { type: 'email', value: u.mail })}${campo('telefono', 'WhatsApp', { type: 'tel', value: u.telefono })}${u.rol === 'Técnico' ? campo('zona', 'Zona', { value: u.zona }) : campo('puesto', 'Puesto', { value: u.puesto })}<p class="error" data-error role="alert"></p><button class="btn btn-p">Guardar</button></form>` });
  };
  App.formularios.cuentaEditar = f => { const u = S.usuario(f.dataset.id), d = UI.datos(f); if (d.correo === u.mail) delete d.correo; return UI.resolver(f, S.cuentas('cambiar', u.id, d), { cerrar: true, limpiar: 'cu', toast: 'Datos guardados' }); };

  /* ---------- Marco ---------- */
  const NAV = [['', 'Informes', 'grafico'], ['supervision', 'Supervisión', 'lista'], ['usuarios', 'Usuarios', 'usuario'], ['historial', 'Historial', 'candado']];
  App.vistas.admin = ruta => {
    const s = ruta.seccion, activa = s === 'casos' ? 'supervision' : NAV.some(n => n[0] === s) ? s : '';
    const cuerpo = s === 'usuarios' ? usuarios() : s === 'supervision' ? supervision() : s === 'casos' && ruta.id ? caso(ruta.id) : s === 'historial' ? historial() : App.informesAdmin(s);
    return `<div class="marco"><nav class="lateral" aria-label="Secciones del Administrador">${NAV.map(([k, t, i]) => `<a href="${BASE}${k ? '/' + k : ''}"${activa === k ? ' aria-current="page"' : ''}>${icono(i)}<span>${t}</span></a>`).join('')}</nav><div class="contenido admin">${cuerpo}</div></div>`;
  };
})();
