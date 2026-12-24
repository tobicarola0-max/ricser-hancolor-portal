/* Taller: control de los equipos que entran para servicio. Lo usa Coordinación: la página por etapas, los pasos dentro
   del caso, la entrega y los comprobantes para imprimir. Las reglas están en el Store: acá solo se pide lo que falta. */
import { U } from '../util.js';
import { Store } from '../almacen.js';
import { App, UI } from '../ui.js';

(() => {
  const { esc, fecha, fechaHora, usd } = U;
  const S = Store;
  const { icono, chip, estado, vacio, kv } = UI;
  const yo = () => App.actor();
  const BASE = '/coordinacion';
  const hoy = () => U.iso(new Date()).slice(0, 10);
  const linkCaso = c => `<a class="caso mono" href="${BASE}/casos/${c.numero}">${c.numero}</a>`;
  const ERROR = '<p class="error" data-error role="alert"></p>';
  const ubicaciones = id => `<datalist id="${id}">${S.UBICACIONES.map(u => `<option value="${esc(u)}">`).join('')}</datalist>`;

  /* ---------- Página ---------- */
  let ver = 'todos';
  const ETAPAS = [
    ['Recién ingresados', ['ingresado']],
    ['En diagnóstico', ['diagnostico']],
    ['Esperando', ['presupuesto', 'repuesto']],
    ['En reparación', ['reparacion', 'prueba']],
    ['Listos para retirar', ['listo']],
  ];
  const desdeEtapa = c => (c.hitos.length ? c.hitos[c.hitos.length - 1].fecha : c.creado);
  const cuandoSale = c => (c.estado === 'listo' ? `Listo ${U.hace(desdeEtapa(c))}` : !c.taller.prometido ? 'Sin fecha prometida' : `${S.vencidoTaller(c) ? 'Era para el' : 'Para el'} ${U.dia(c.taller.prometido)}`);
  const tarjeta = c => {
    const e = S.equipo(c.equipoId), tarde = S.vencidoTaller(c), d = S.diasEnTaller(c);
    return `<a class="tarjeta t-taller${tarde ? ' alerta-t' : ''}" href="${BASE}/casos/${c.numero}">
      <span class="t-h"><span class="mono">${c.numero}</span>${tarde ? `<span class="t-al">${icono('alerta')}</span>` : ''}</span>
      <span class="t-eq">${App.miniatura(e)}<span><b>${App.estrella(c.clienteId)}${esc(S.cliente(c.clienteId).nombre)}</b><small>${esc(e.modelo)}</small></span></span>
      <small class="t-l">${icono('mapa')}${esc(c.taller.ubicacion)} · ${d ? `${U.plural(d, 'día', 'días')} acá` : 'entró hoy'}</small>
      <small class="t-l${c.tecnicoId ? '' : ' tarde'}">${icono('usuario')}${c.taller.reparaciones.length ? `Reparó ${esc(S.reparadores(c)[0])}` : c.tecnicoId ? esc(S.nombreTecnico(c.tecnicoId)) : 'Sin técnico'}</small>
      <span class="t-f">${['presupuesto', 'repuesto', 'prueba'].includes(c.estado) ? estado(c) : ''}<small class="${tarde ? 'tarde' : ''}">${esc(cuandoSale(c))}</small></span></a>`;
  };
  const DETALLE = {
    'taller-vencido': c => `prometido para el ${U.dia(c.taller.prometido)}, ${S.estadoInfo(c).texto.toLowerCase()}`,
    'taller-presupuesto': c => `presupuesto de ${usd(c.taller.presupuesto.monto)} enviado ${U.hace(c.taller.presupuesto.enviado)}`,
    'taller-retiro': c => `listo ${U.hace(desdeEtapa(c))}, en ${c.taller.ubicacion.toLowerCase()}`,
    'taller-repuesto': c => { const r = c.taller.repuestos.filter(x => x.estado === 'pedido' && x.eta).sort((x, y) => x.eta.localeCompare(y.eta))[0]; return `${r.pieza} de ${r.proveedor}, esperado para el ${U.dia(r.eta)}`; },
  };
  const alertaHTML = r => {
    const c = S.caso(r.casoId), e = S.equipo(c.equipoId);
    return `<li class="rec sev-${r.severidad}"><span class="rec-i">${icono('alerta')}</span>
      <div><b>${esc(r.titulo)} · ${esc(e.modelo)}</b><small>${linkCaso(c)} · ${App.estrella(c.clienteId)}${esc(S.cliente(c.clienteId).nombre)} · ${esc(DETALLE[r.tipo](c))}</small></div>
      <span class="acciones"><button type="button" class="btn btn-sm btn-wa" data-accion="whatsapp" data-caso="${c.id}">${icono('whatsapp')}Cliente</button><a class="btn btn-sm" href="${BASE}/casos/${c.numero}">Abrir</a><button type="button" class="btn-link" data-accion="posponer" data-caso="${c.id}">Posponer 1 día</button></span></li>`;
  };
  App.alertasTaller = coord => S.recordatorios().filter(r => r.tipo.startsWith('taller-') && (!coord || S.caso(r.casoId).coordinadorId === coord));

  App.tallerHTML = () => {
    const mio = c => ver === 'todos' || c.coordinadorId === App.estado.coord;
    const lista = S.enTaller().filter(mio).sort((a, b) => a.taller.ingreso.localeCompare(b.taller.ingreso));
    const alertas = App.alertasTaller(ver === 'mios' ? App.estado.coord : '');
    const entregados = S.db.casos.filter(c => c.tipo === 'taller' && c.taller.retiro && mio(c)).sort((a, b) => b.taller.retiro.fecha.localeCompare(a.taller.retiro.fecha)).slice(0, 8);
    const dato = (n, t, alerta) => `<div class="dato${alerta && n ? ' dato-alerta' : ''}"><b class="mono">${n}</b><span>${t}</span></div>`;
    return App.cabeceraPagina('Taller', 'Equipos que entraron para servicio: en qué etapa están, dónde están y cuándo salen.', `<div class="seg" role="group" aria-label="Qué equipos ver">${[['todos', 'Todos'], ['mios', 'Mi cartera']].map(([v, t]) => `<button type="button" data-accion="verTaller" data-v="${v}" aria-pressed="${ver === v}">${t}</button>`).join('')}</div><button type="button" class="btn btn-p" data-accion="ingresoTaller">${icono('mas')}Registrar ingreso</button>`) + App.tabsTaller('') +
      `<div class="datos taller-n">${dato(lista.length, 'equipos en el taller')}${dato(lista.filter(S.vencidoTaller).length, 'pasados de fecha', true)}${dato(lista.filter(c => c.estado === 'presupuesto').length, 'esperan la aprobación')}${dato(lista.filter(c => c.estado === 'listo').length, 'listos para retirar')}</div>` +
      (alertas.length ? App.seccionHTML('Para resolver', `<ul class="recs">${alertas.map(alertaHTML).join('')}</ul>`, `<span class="cuenta-h mono">${alertas.length}</span>`) : '') +
      App.seccionHTML('Equipos por etapa', lista.length ? `<div class="tablero etapas">${ETAPAS.map(([nombre, estados]) => {
        const col = lista.filter(c => estados.includes(c.estado));
        return `<section class="col"><h2>${nombre} <span class="mono">${col.length}</span></h2>${col.map(tarjeta).join('') || '<p class="nada">Nada acá.</p>'}</section>`;
      }).join('')}</div>` : vacio('No hay equipos en el taller.')) +
      App.seccionHTML('Últimas entregas', App.tablaHTML(['Retirado', 'Caso', 'Cliente', 'Equipo', 'Qué se hizo', 'Días en el taller', 'A término'], entregados.map(c => ({ href: `${BASE}/casos/${c.numero}`, celdas: [
        `${fecha(c.taller.retiro.fecha)}<small>${esc(c.taller.retiro.quien)}</small>`, linkCaso(c), `${App.estrella(c.clienteId)}${esc(S.cliente(c.clienteId).nombre)}`, esc(S.equipo(c.equipoId).modelo), `<span class="det">${esc(c.resolucion)}</span>${c.taller.reparaciones.length ? `<small>reparó ${esc(S.reparadores(c).join(' y '))}</small>` : ''}`, `<span class="mono">${S.diasEnTaller(c)}</span>`,
        c.taller.prometidoInicial ? chip(S.dentroDePlazo(c) ? 'A término' : 'Tarde', S.dentroDePlazo(c) ? 'ok' : 'peligro') : '<span class="tenue">Sin fecha</span>'] })), { vacio: 'Todavía no se entregó ningún equipo.' }));
  };
  App.acciones.verTaller = el => { ver = el.dataset.v; App.pintar(); };

  /* ---------- Próximo paso, dentro del caso ---------- */
  /* Si el técnico ya anotó algo en su portal, el diagnóstico arranca con eso */
  const notaDelTecnico = c => { const n = S.nombreTecnico(c.tecnicoId), o = n ? c.observaciones.filter(x => x.quien === n) : []; return o.length ? o[o.length - 1].texto : ''; };
  const diagnostico = c => `<label class="campo"><span>Diagnóstico técnico</span><textarea name="diagnostico" rows="3" data-borrador="tal:${c.id}:diag" placeholder="Qué falla y qué hace falta">${esc(c.taller.diagnostico || notaDelTecnico(c))}</textarea></label>`;
  const irA = (id, texto, principal) => `<button type="button" class="btn btn-block${principal ? ' btn-p' : ''}" data-accion="irA" data-id="${id}">${texto}</button>`;
  /* Lo que falta para terminar, con un toque se va a cada bloque */
  const chequeo = c => {
    const t = c.taller, rs = t.repuestos.filter(r => r.estado !== 'liberado'), faltan = rs.filter(r => ['falta', 'pedido'].includes(r.estado)), p = t.presupuesto;
    const item = (tono, texto, id) => `<li class="${tono}">${icono(tono === 'ok' ? 'ok' : tono === 'mal' ? 'alerta' : 'reloj')}<button type="button" class="btn-link" data-accion="irA" data-id="${id}">${texto}</button></li>`;
    const repuestos = !rs.length ? item('', 'Repuestos: ninguno anotado', 'tal-repuestos') : faltan.length ? item('mal', `Repuestos: ${esc(faltan.map(r => `${r.pieza} ${r.estado === 'pedido' ? 'pedido' : 'falta'}`).join(', '))}`, 'tal-repuestos') : item('ok', 'Repuestos: listos', 'tal-repuestos');
    const presu = c.cobertura === 'garantia' && !p && !t.borrador ? '' : t.borrador ? item('', `Presupuesto: borrador de <span data-total>${usd(S.totalPresupuesto(t.borrador.lineas))}</span>`, 'tal-presupuesto') : p ? item(p.respuesta === 'aprobado' ? 'ok' : '', `Presupuesto: ${usd(p.monto)}, ${{ pendiente: 'sin respuesta', aprobado: 'aprobado', rechazado: 'no aprobado' }[p.respuesta]}`, 'tal-presupuesto') : item('', 'Presupuesto: sin armar', 'tal-presupuesto');
    const quien = t.reparaciones.length ? item('ok', `Reparó ${esc(S.reparadores(c).join(' y '))}`, 'tal-reparacion') : item('', 'Quién reparó: sin anotar', 'tal-reparacion');
    return `<ul class="chequeo">${repuestos}${presu}${quien}</ul>`;
  };
  const queSeHizo = c => `<label class="campo"><span>Qué se hizo (lo lee el cliente)</span><textarea name="trabajo" rows="3" data-borrador="tal:${c.id}:trab">${esc(c.taller.trabajo || c.taller.reparaciones.map(r => r.trabajo).join(' '))}</textarea></label>`;
  const PASOS = {
    ingresado: c => `<form data-form="tallerIniciar" data-caso="${c.id}" class="apilado">
        <label class="campo"><span>Técnico</span><select name="tecnico" data-borrador="tal:${c.id}:tec">${UI.select([['', 'Elegí el técnico'], ...S.tecnicos().sort((a, b) => Number(b.coordinadorId === c.coordinadorId) - Number(a.coordinadorId === c.coordinadorId)).map(t => [t.id, t.nombre])], c.tecnicoId)}</select></label>
        <label class="campo"><span>Entrega prometida (opcional)</span><input type="date" name="prometido" min="${hoy()}" data-borrador="tal:${c.id}:prom"></label>
        <label class="campo"><span>Dónde queda</span><input name="ubicacion" list="ubic-paso" value="${esc(c.taller.ubicacion)}" data-borrador="tal:${c.id}:ubi"></label>${ubicaciones('ubic-paso')}
        ${ERROR}<button class="btn btn-p btn-block">Empezar el diagnóstico</button></form>`,
    diagnostico: c => {
      const pendiente = S.conCargoPendiente(c), b = c.taller.borrador;
      return `<form data-form="tallerSeguir" data-caso="${c.id}" class="apilado">${diagnostico(c)}${chequeo(c)}${ERROR}${pendiente
        ? `${b ? `<button type="button" class="btn btn-p btn-block" data-accion="preMandar" data-caso="${c.id}"><span>Mandar el presupuesto de <span data-total>${usd(S.totalPresupuesto(b.lineas))}</span></span></button>` : irA('tal-presupuesto', 'Armar el presupuesto', true)}<button class="btn btn-block" value="sinCargo">Reparar sin cargo</button>`
        : `<button class="btn btn-p btn-block" value="reparar">${c.cobertura === 'garantia' ? 'Reparar en garantía' : 'Empezar la reparación'}</button>`}</form>`;
    },
    presupuesto: c => `<p class="ayuda">${S.nombrePresupuesto(c.taller.presupuesto)}: <b>${usd(c.taller.presupuesto.monto)}</b>, enviado ${U.hace(c.taller.presupuesto.enviado)}. Falta la respuesta de ${esc(S.contacto(c.contactoId).nombre.split(' ')[0])}.</p>
      <div class="dos-botones"><button type="button" class="btn btn-p" data-accion="tallerRespuesta" data-caso="${c.id}" data-ok="1">Lo aprobó</button><button type="button" class="btn" data-accion="tallerRespuesta" data-caso="${c.id}">No lo aprobó</button></div>${chequeo(c)}`,
    repuesto: c => {
      const pedidos = c.taller.repuestos.filter(r => r.estado === 'pedido');
      return `<p class="ayuda">${pedidos.length ? `Espera ${pedidos.map(r => `<b>${esc(r.pieza)}</b>${r.eta ? ` (llega ${U.dia(r.eta)})` : ''}`).join(' y ')}.` : 'Ya llegaron todos los repuestos.'}</p>${chequeo(c)}
        <form data-form="tallerSeguir" data-caso="${c.id}" class="apilado">${ERROR}<button class="btn btn-block${pedidos.length ? '' : ' btn-p'}" value="reparar">${pedidos.length ? 'Seguir sin esperar' : 'Seguir con la reparación'}</button></form>`;
    },
    reparacion: c => {
      const anotado = c.taller.reparaciones.length;
      return `${chequeo(c)}${anotado ? '' : irA('tal-reparacion', 'Anotar quién reparó', true)}<form data-form="tallerTerminar" data-caso="${c.id}" class="apilado">${anotado ? queSeHizo(c) : ''}
        ${ERROR}<button class="btn btn-block" value="prueba">Pasar a prueba</button><button class="btn btn-block${anotado ? ' btn-p' : ''}" value="listo">Listo para retirar</button></form>`;
    },
    prueba: c => `${chequeo(c)}<form data-form="tallerTerminar" data-caso="${c.id}" class="apilado">${queSeHizo(c)}
        ${ERROR}<button class="btn btn-p btn-block" value="listo">Pasó la prueba: listo para retirar</button><button class="btn btn-block" value="volver">Falló: volver a reparación</button></form>`,
    listo: c => `<p class="ayuda">${c.taller.sinReparar ? 'No aprobaron el presupuesto: sale sin reparar.' : `${c.taller.reparaciones.length ? `Reparó ${esc(S.reparadores(c).join(' y '))}. ` : ''}${esc(c.taller.trabajo)}`}</p>
      <button type="button" class="btn btn-p btn-block" data-accion="tallerEntregar" data-caso="${c.id}">${icono('ok')}Registrar la entrega</button>
      <button type="button" class="btn-link" data-accion="tallerVolver" data-caso="${c.id}">${c.taller.sinReparar ? 'Cambió de idea: hacer otro presupuesto' : 'Volver a reparación'}</button>`,
  };
  App.tallerPaso = c => PASOS[c.estado](c);

  App.formularios.tallerIniciar = f => { const id = f.dataset.caso; return UI.resolver(f, S.iniciarTaller(id, UI.datos(f), yo()), { limpiar: 'tal:' + id, toast: 'Equipo en diagnóstico' }); };
  App.formularios.tallerSeguir = (f, ev) => {
    const id = f.dataset.caso, d = UI.datos(f), sinCargo = !!(ev && ev.submitter && ev.submitter.value === 'sinCargo');
    return UI.resolver(f, S.repararTaller(id, Object.assign(d, { sinCargo }), yo()), { limpiar: 'tal:' + id, toast: 'Equipo en reparación' });
  };
  App.formularios.tallerTerminar = (f, ev) => {
    const id = f.dataset.caso, hacer = ev && ev.submitter ? ev.submitter.value : 'listo';
    if (hacer === 'prueba') return UI.resolver(f, S.probarTaller(id, yo()), { toast: 'Equipo en prueba' });
    if (hacer === 'volver') return UI.resolver(f, S.repararTaller(id, { nota: 'No pasó la prueba' }, yo()), { toast: 'Vuelve a reparación' });
    return UI.resolver(f, S.terminarTaller(id, UI.datos(f), yo()), { limpiar: 'tal:' + id, toast: 'Listo para retirar: avisale por WhatsApp' });
  };
  App.acciones.tallerVolver = async el => { const r = await S.retomarTaller(el.dataset.caso, yo()); UI.toast(r.error || (S.caso(el.dataset.caso).estado === 'diagnostico' ? 'Vuelve a diagnóstico: armá otro presupuesto' : 'Vuelve a reparación')); };

  App.acciones.tallerRespuesta = el => {
    const c = S.caso(el.dataset.caso), si = !!el.dataset.ok, p = c.taller.presupuesto, antes = S.aprobadoAntes(c);
    const sigue = si ? 'El equipo pasa a reparación.' : antes ? `Se sigue con lo que ya había aprobado: ${S.nombrePresupuesto(antes)}, ${usd(antes.monto)}.` : 'El equipo queda listo para retirar, sin reparar.';
    UI.modal({ titulo: si ? 'Presupuesto aprobado' : 'No aprobaron el presupuesto', cuerpo: () => `<form data-form="tallerRespuesta" data-caso="${c.id}" data-ok="${si ? 1 : ''}" class="apilado">
      <p class="ayuda">${usd(p.monto)} · ${esc(p.detalle)}. ${sigue}</p>${si && p.vence < hoy() ? `<p class="alerta t-aviso">${icono('alerta')}<span>Venció el ${fecha(p.vence)}: confirmá que los precios sigan iguales.</span></p>` : ''}
      <label class="campo"><span>Quién respondió</span><input name="quien" value="${esc(S.contacto(c.contactoId).nombre)}"></label>
      <label class="campo"><span>Nota (opcional)</span><input name="nota" placeholder="Ej.: por WhatsApp, pide factura a la S.R.L."></label>
      ${ERROR}<button class="btn btn-p">${si ? 'Anotar la aprobación' : 'Anotar la respuesta'}</button></form>` });
  };
  App.formularios.tallerRespuesta = f => UI.resolver(f, S.responderPresupuesto(f.dataset.caso, !!f.dataset.ok, UI.datos(f), yo()), { cerrar: true, toast: () => (f.dataset.ok ? 'Aprobado: a reparar' : S.caso(f.dataset.caso).estado === 'listo' ? 'Queda listo para retirar' : 'Sigue con lo ya aprobado') });

  App.acciones.tallerFecha = el => {
    const c = S.caso(el.dataset.caso), antes = c.taller.prometido;
    UI.modal({ titulo: antes ? 'Cambiar la fecha de entrega' : 'Prometer la fecha de entrega', cuerpo: () => `<form data-form="tallerFecha" data-caso="${c.id}" class="apilado">
      <label class="campo"><span>Nueva fecha</span><input type="date" name="fecha" min="${hoy()}" value="${esc(antes >= hoy() ? antes : '')}"></label>
      <label class="campo"><span>${antes ? 'Por qué cambia' : 'Nota (opcional)'}</span><input name="motivo" placeholder="Ej.: demora en el repuesto"></label>
      <p class="ayuda">${antes ? 'Para los informes cuenta la primera fecha prometida. ' : ''}Queda pendiente avisarle al cliente por WhatsApp.</p>
      ${ERROR}<button class="btn btn-p">Guardar la fecha</button></form>` });
  };
  App.formularios.tallerFecha = f => { const d = UI.datos(f); return UI.resolver(f, S.cambiarPromesa(f.dataset.caso, d.fecha, d.motivo, yo()), { cerrar: true, toast: 'Fecha guardada: avisale al cliente' }); };
  /* El técnico avisó desde su portal que terminó: Coordinación revisa y sigue con la entrega */
  App.cierreTecnicoTaller = c => (S.cierrePendiente(c) ? `<p class="alerta t-ok">${icono('ok')}<span><b>${esc(c.taller.cierreTecnico.quien)} terminó el trabajo</b> (${U.hace(c.taller.cierreTecnico.fecha)}): ${esc(c.taller.cierreTecnico.resumen)}</span></p>` : '');
  App.formularios.tallerTecnico = f => UI.resolver(f, S.asignarTaller(f.dataset.caso, UI.datos(f).tecnico, yo()), { toast: 'Técnico asignado: ya lo ve en su portal' });
  App.formularios.tallerUbicar = f => UI.resolver(f, S.ubicarTaller(f.dataset.caso, UI.datos(f).ubicacion, yo()), { toast: 'Ubicación actualizada' });

  App.acciones.tallerEntregar = el => {
    const c = S.caso(el.dataset.caso), t = c.taller;
    UI.modal({ titulo: `Entrega · ${c.numero}`, ancho: 'ancho', cuerpo: () => `<form data-form="tallerEntrega" data-caso="${c.id}" class="apilado">
      <label class="campo"><span>Quién retira</span><input name="quien" data-borrador="tal:${c.id}:quien" value="${esc(S.contacto(c.contactoId).nombre)}"></label>
      ${t.accesorios.length ? UI.casillas('accesorios', t.accesorios.map(a => [a, a]), { leyenda: 'Qué se lleva: marcá lo que devolvés', borrador: `tal:${c.id}:dev` }) : ''}
      ${t.otros ? `<p class="ayuda">También dejó: ${esc(t.otros)}.</p>` : ''}
      ${UI.opciones('resultado', Object.entries(S.RESULTADOS).map(([k, n]) => [k, n]), App.borradores[`tal:${c.id}:res`] || (t.sinReparar ? 'sin-reparar' : 'operativo'), { leyenda: 'Cómo sale el equipo', borrador: `tal:${c.id}:res` })}
      <label class="campo"><span>Nota (opcional)</span><input name="nota" data-borrador="tal:${c.id}:nota" placeholder="Ej.: no se devuelve la caja, quedó rota"></label>
      <label class="check"><input type="checkbox" name="conforme" value="1">Quien retira revisó el equipo y está conforme</label>
      ${ERROR}<button class="btn btn-p">Entregar y cerrar el caso</button></form>` });
  };
  App.formularios.tallerEntrega = async f => {
    const id = f.dataset.caso, r = await S.entregarTaller(id, Object.assign(UI.datos(f), { accesorios: new FormData(f).getAll('accesorios') }), yo());
    if (r.error) return UI.fallo(f, r.error);
    UI.limpiar('tal:' + id); UI.cerrarModal();
    UI.toast('Equipo entregado y caso cerrado', { tono: 'ok' });
    App.pintar();
  };

  /* ---------- Ficha del ingreso ---------- */
  App.tallerFicha = c => {
    const t = c.taller, activo = S.abierto(c);
    return App.seccionHTML('Ingreso al taller', kv([
      ['Ingresó', `${fechaHora(t.ingreso)}<small>lo trajo ${esc(t.trajo)} · recibió ${esc(t.recibio)}</small>`],
      ['Técnico a cargo', c.tecnicoId ? esc(S.nombreTecnico(c.tecnicoId)) : 'Sin asignar'],
      ['Qué dejó', t.accesorios.concat(t.otros || []).map(esc).join(', ') || 'Solo el equipo'],
      ['Estado al ingresar', esc(t.estadoFisico) || 'Sin observaciones'],
      ['Entrega prometida', t.prometido ? `${U.dia(t.prometido)}${S.vencidoTaller(c) ? ' ' + chip('Pasada', 'peligro') : ''}${t.prometidoInicial !== t.prometido ? `<small>primero se prometió para el ${U.dia(t.prometidoInicial)}</small>` : ''}` : 'Sin fecha'],
      ['Cobertura', c.cobertura === 'garantia' ? 'En garantía' : t.sinCargo ? 'Sin cargo (no entra en garantía)' : 'Con cargo'],
      t.diagnostico && ['Diagnóstico', `${esc(t.diagnostico)}${c.tecnicoId ? `<small>${esc(S.nombreTecnico(c.tecnicoId))}</small>` : ''}`],
      t.trabajo && ['Trabajo realizado', esc(t.trabajo)],
      t.reparaciones.length && ['Reparó', esc(S.reparadores(c).join(' y '))],
      t.retiro && ['Retiró', `${esc(t.retiro.quien)} · ${fechaHora(t.retiro.fecha)}<small>${esc(S.RESULTADOS[t.retiro.resultado])}${t.retiro.nota ? ' · ' + esc(t.retiro.nota) : ''}</small>`],
    ].filter(Boolean)) + (activo ? `<div class="taller-acc"><form data-form="tallerUbicar" data-caso="${c.id}" class="en-fila"><label class="campo"><span>Dónde está</span><input name="ubicacion" list="ubic-ficha" value="${esc(t.ubicacion)}"></label><button class="btn">Mover</button>${ERROR}</form>${ubicaciones('ubic-ficha')}${S.EN_BANCO.includes(c.estado) ? `<form data-form="tallerTecnico" data-caso="${c.id}" class="en-fila"><label class="campo"><span>Técnico a cargo</span><select name="tecnico">${UI.select(S.tecnicos().sort((a, b) => Number(b.coordinadorId === c.coordinadorId) - Number(a.coordinadorId === c.coordinadorId) || a.nombre.localeCompare(b.nombre)).map(x => [x.id, x.nombre]), c.tecnicoId)}</select></label><button class="btn">Asignar</button>${ERROR}</form>` : ''}${c.estado !== 'listo' ? `<button type="button" class="btn" data-accion="tallerFecha" data-caso="${c.id}">${t.prometido ? 'Cambiar la fecha' : 'Prometer una fecha'}</button>` : ''}</div>` : ''),
    `<span class="acciones"><button type="button" class="btn btn-sm" data-accion="comprobante" data-caso="${c.id}" data-de="ingreso">${icono('archivo')}Imprimir ingreso</button>${t.retiro ? `<button type="button" class="btn btn-sm" data-accion="comprobante" data-caso="${c.id}" data-de="entrega">${icono('archivo')}Imprimir entrega</button>` : ''}</span>`);
  };

  /* ---------- Comprobantes para imprimir y firmar: ingreso, presupuesto y entrega ---------- */
  const url = r => new URL(r, location.href).href;
  const fila = (k, v) => (v ? `<tr><th>${k}</th><td>${v}</td></tr>` : '');
  const lista = (titulo, l, nada) => `<h2>${titulo}</h2>${l.length ? `<ul>${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${nada}</p>`}`;
  const HOJAS = {
    ingreso: (c, t, e) => ({ titulo: 'Comprobante de ingreso al taller', sub: `Recibido el ${fechaHora(t.ingreso)} por ${esc(t.recibio)}`, firmas: ['Firma y aclaración de quien entrega el equipo', 'Firma de Ricser'],
      cuerpo: `<table>${fila('Lo trajo', esc(t.trajo))}${fila('Falla informada', esc(c.descripcion))}${fila('Estado al ingresar', esc(t.estadoFisico) || 'Sin observaciones')}${fila('Cobertura', c.cobertura === 'garantia' ? 'En garantía' : 'Con cargo: se repara con el presupuesto aprobado')}${fila('Entrega estimada', t.prometido ? fecha(t.prometido) : 'A confirmar')}</table>
        ${lista('Deja con el equipo', t.accesorios.concat(t.otros || []), 'Solo el equipo.')}`, pie: `Seguí el estado con el número de caso en ${url(`/seguimiento/${c.numero}`)}<br>` }),
    presupuesto: (c, t) => {
      const p = t.presupuesto;
      return { titulo: `Presupuesto ${S.nombrePresupuesto(p)}`, sub: `Emitido el ${fecha(p.enviado)} · vale hasta el ${fecha(p.vence)}`, firmas: ['Firma y aclaración de quien lo aprueba', 'Firma de Ricser'],
        cuerpo: `<table>${fila('Diagnóstico', esc(t.diagnostico))}${fila('Entrega estimada', t.prometido ? fecha(t.prometido) : 'A confirmar')}</table>
          <h2>Trabajo a realizar</h2><table class="pre"><thead><tr><th>Detalle</th><th>Cantidad</th><th>Precio</th><th>Subtotal</th></tr></thead><tbody>${p.lineas.map(x => `<tr><td>${esc(x.detalle)}</td><td>${U.num(x.cantidad)}${x.tipo === 'mano' ? ' h' : ''}</td><td>${usd(x.unitario)}</td><td>${usd(S.subtotal(x))}</td></tr>`).join('')}<tr class="t"><td colspan="3">Total</td><td>${usd(p.monto)}</td></tr></tbody></table>
          ${p.condiciones ? `<p>${esc(p.condiciones)}</p>` : ''}`, pie: '' };
    },
    entrega: (c, t) => ({ titulo: 'Comprobante de entrega', sub: `Retirado el ${fechaHora(t.retiro.fecha)}`, firmas: ['Firma y aclaración de quien retira', 'Firma de Ricser'],
      cuerpo: `<table>${fila('Retira', esc(t.retiro.quien))}${fila('Trabajo realizado', esc(t.trabajo || S.RESULTADOS[t.retiro.resultado]))}${fila('Reparado por', t.reparaciones.map(r => `${esc(S.nombreTecnico(r.tecnicoId))}, ${fecha(r.fecha)}`).join('<br>'))}${fila('Sale', esc(S.RESULTADOS[t.retiro.resultado]))}${fila('Nota', esc(t.retiro.nota))}</table>
        ${lista('Repuestos cambiados', t.reparaciones.flatMap(r => S.repuestosDe(c, r)).map(x => `${x.pieza} × ${x.cantidad}`), 'Ninguno.')}${lista('Se lleva', t.retiro.accesorios, 'Solo el equipo.')}`, pie: '' }),
  };
  function documento(c, de) {
    const t = c.taller, e = S.equipo(c.equipoId), p = S.contacto(c.contactoId), h = HOJAS[de](c, t, e);
    return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${c.numero} · ${h.titulo}</title><style>
      @page{size:A4;margin:14mm}*{box-sizing:border-box}body{margin:0;font:13px/1.5 "Segoe UI",Arial,sans-serif;color:#12151b}
      header{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:14px 18px;background:#000f16;color:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
      header img{height:34px}header b{font-size:20px;font-family:Consolas,monospace}h1{font-size:22px;margin:18px 0 4px}.sub{color:#4a5560;margin:0 0 14px}
      table{width:100%;border-collapse:collapse}th{width:34%;text-align:left;font-weight:600;color:#4a5560}th,td{padding:7px 8px;border-bottom:1px solid #d5dade;vertical-align:top}
      .pre th{width:auto}.pre td:nth-child(n+2),.pre th:nth-child(n+2){text-align:right;white-space:nowrap}.pre .t td{font-weight:700;font-size:15px;border-bottom:0}
      h2{font-size:14px;margin:18px 0 6px}ul{margin:0;padding:0;list-style:none;display:grid;grid-template-columns:1fr 1fr;gap:4px 20px}li::before{content:"☑ "}
      .firmas{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:60px}.firmas div{border-top:1px solid #12151b;padding-top:6px;text-align:center}
      .pie{margin-top:26px;font-size:11.5px;color:#4a5560}@media screen{body{max-width:820px;margin:24px auto;padding:0 16px}}</style></head>
      <body><header><img src="${url('/assets/marca/ricser-logo-blanco.webp')}" alt="Ricser"><b>${c.numero}</b></header>
      <h1>${h.titulo}</h1><p class="sub">${h.sub}</p>
      <table>${fila('Cliente', esc(S.cliente(c.clienteId).nombre))}${fila('Contacto', `${esc(p.nombre)} · ${esc(p.telefono)}`)}${fila('Equipo', `${esc(e.modelo)} · serie ${esc(e.serie)}${e.lote ? ` · lote ${esc(e.lote)}` : ''}`)}</table>
      ${h.cuerpo}<div class="firmas">${h.firmas.map(x => `<div>${x}</div>`).join('')}</div>
      <p class="pie">${h.pie}Ricser · Servicio Técnico</p></body></html>`;
  }
  App.acciones.comprobante = el => {
    const w = window.open('', '_blank');
    if (!w) return UI.toast('El navegador bloqueó la ventana: permití las ventanas emergentes para imprimir.');
    w.document.write(documento(S.caso(el.dataset.caso), el.dataset.de));
    w.document.close();
    /* La impresión se pide desde acá: la página nueva no puede ejecutar código propio */
    const logo = w.document.images[0], imprimir = () => setTimeout(() => w.print(), 60);
    if (logo && !logo.complete) { logo.onload = imprimir; logo.onerror = imprimir; } else imprimir();
  };
})();
