/* Taller: el trabajo de cada reparación, dentro del caso. Tres bloques que se llenan en orden:
   1. Repuestos: se anota qué hace falta, el portal dice si hay en el depósito y lo que no hay se pide.
   2. Presupuesto: renglones de mano de obra, repuestos y otros, con total, versiones, WhatsApp e impresión.
   3. Quién hizo la reparación: técnico, fecha, horas, qué hizo y qué repuestos usó. Sin eso no se puede terminar.
   También está la página del depósito (repuestos en stock). Las reglas están en el Store. */
import { U } from '../util.js';
import { Store } from '../almacen.js';
import { App, UI } from '../ui.js';

(() => {
  const { esc, fecha, usd, num } = U;
  const S = Store;
  const { $, icono, chip } = UI;
  const yo = () => App.actor();
  const BASE = '/coordinacion';
  const hoy = () => U.iso(new Date()).slice(0, 10);
  const ERROR = '<p class="error" data-error role="alert"></p>';
  const bloque = (id, titulo, cuerpo, extra = '') => `<section class="bloque" id="${id}" tabindex="-1"><div class="bloque-h"><h2>${titulo}</h2>${extra}</div>${cuerpo}</section>`;
  const piezasLista = id => `<datalist id="${id}">${[...new Set(S.PIEZAS.concat(S.db.stock.map(x => x.pieza)))].sort().map(p => `<option value="${esc(p)}">`).join('')}</datalist>`;
  const enObra = c => ['ingresado', 'diagnostico', 'presupuesto', 'repuesto', 'reparacion', 'prueba'].includes(c.estado);
  /* Lo que se está escribiendo en "Próximo paso" cuenta como diagnóstico aunque todavía no se haya guardado */
  const diagnosticoActual = c => App.borradores[`tal:${c.id}:diag`] || c.taller.diagnostico;

  App.acciones.irA = el => {
    const s = document.getElementById(el.dataset.id);
    if (!s) return;
    s.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const c = s.querySelector('input, select, textarea, button');
    if (c) c.focus({ preventScroll: true });
  };

  /* ---------- 1 · Repuestos: ¿hay o se pide? ---------- */
  const VARIOS = { falta: 'faltan', reservado: 'reservados', pedido: 'pedidos', llego: 'llegaron', usado: 'usados' };
  function dondeEsta(c, r) {
    const caso = r.casoId && S.caso(r.casoId);
    if (r.estado === 'falta') {
      const { stock: x, hay } = S.hayPara(c, r);
      if (!x) return chip('No figura en el depósito', 'peligro');
      if (!hay) return chip(`Sin stock en ${x.ubicacion}`, 'peligro');
      return chip(hay >= r.cantidad ? `Hay ${hay} en ${x.ubicacion}` : `Hay ${hay} de ${r.cantidad} en ${x.ubicacion}`, hay >= r.cantidad ? 'ok' : 'aviso');
    }
    if (r.estado === 'reservado') { const x = S.stockDe(r.stockId); return `del depósito, ${esc(x ? x.ubicacion : '—')}`; }
    const rep = r.reposicionId && S.db.reposiciones.find(p => p.id === r.reposicionId);
    if (r.estado === 'pedido' && rep) return `a HanColor<small>${rep.estado === 'despachado' ? `despachado ${U.hace(rep.despachado)} · guía <span class="mono">${esc(rep.guia)}</span>${rep.eta ? ` · llega ${U.dia(rep.eta)}` : ''}` : `pedido ${U.hace(rep.pedido)}: falta que HanColor lo despache`}</small>`;
    if (r.estado === 'pedido') return `a ${esc(r.proveedor)}${caso ? ` · <a class="mono" href="${BASE}/casos/${caso.numero}">${caso.numero}</a><small>${esc(S.estadoInfo(caso).texto)}</small>` : ''}${r.eta ? `<small>llega ${U.dia(r.eta)}${r.eta < hoy() ? ': atrasado' : ''}</small>` : ''}`;
    if (r.estado === 'llego') return `llegó el ${fecha(r.fecha)}, para esta reparación`;
    if (r.estado === 'usado') return `lo usó ${esc(r.quien)} el ${fecha(r.fecha)}`;
    return r.enCamino ? 'viene en camino: va al depósito' : 'no se usó';
  }
  function accionesRep(c, r) {
    if (!S.abierto(c)) return '';
    const b = (accion, texto, principal) => `<button type="button" class="btn btn-sm${principal ? ' btn-p' : ''}" data-accion="${accion}" data-caso="${c.id}" data-id="${r.id}">${texto}</button>`;
    const soltar = texto => `<button type="button" class="btn-link" data-accion="repSoltar" data-caso="${c.id}" data-id="${r.id}">${texto}</button>`;
    if (r.estado === 'falta') return (S.hayPara(c, r).hay > 0 ? b('repReservar', 'Reservar', true) + b('repPedir', 'Pedir') : b('repPedir', 'Hacer el pedido', true)) + soltar('No hace falta');
    if (r.estado === 'pedido') return (r.casoId ? '' : b('repLlego', 'Llegó', true)) + soltar('Ya no hace falta');
    if (r.estado === 'liberado') return r.enCamino && !r.casoId ? b('repLlego', 'Llegó al depósito') : '';
    if (r.estado === 'usado') return enObra(c) ? soltar('No se usó') : '';
    return soltar(r.estado === 'llego' ? 'Pasar al depósito' : 'Soltar');
  }
  function repuestosHTML(c) {
    const rs = c.taller.repuestos, puede = enObra(c), conStock = rs.filter(r => r.estado === 'falta' && S.hayPara(c, r).hay > 0).length;
    const resumen = Object.entries(S.ESTADO_REP).filter(([k]) => k !== 'liberado').map(([k, [n, t]]) => { const q = rs.filter(r => r.estado === k).length; return q ? chip(`${q} ${q === 1 ? n.toLowerCase() : VARIOS[k]}`, t) : ''; }).join('');
    const tabla = rs.length ? App.tablaHTML(['Repuesto', 'Cantidad', 'Estado', 'Stock y dónde está', ''], rs.map(r => ({ clase: r.estado === 'liberado' ? 'apagada' : '', celdas: [`<b>${esc(r.pieza)}</b>`, `<span class="mono">${r.cantidad}</span>`, chip(...S.ESTADO_REP[r.estado]), dondeEsta(c, r), `<span class="acciones">${accionesRep(c, r)}</span>`] })))
      : `<p class="nada">${puede ? 'Anotá qué repuestos hacen falta y te decimos si hay en el depósito.' : 'No se anotaron repuestos.'}</p>`;
    return bloque('tal-repuestos', 'Repuestos', `<div class="apilado">${tabla}
      ${puede ? `<form data-form="repSumar" data-caso="${c.id}" class="en-fila rep-sumar"><label class="campo crece"><span>Qué repuesto hace falta</span><input name="pieza" list="rep-piezas" autocomplete="off" data-borrador="rep:${c.id}:p" placeholder="Ej.: Placa principal"></label><label class="campo corto"><span>Cantidad</span><input type="number" min="1" max="99" name="cantidad" value="1" data-borrador="rep:${c.id}:c"></label><button class="btn btn-p">Ver si hay</button>${ERROR}</form>${piezasLista('rep-piezas')}
      <div class="acciones izq">${conStock > 1 ? `<button type="button" class="btn btn-sm" data-accion="repTodo" data-caso="${c.id}">Reservar los ${conStock} que hay</button>` : ''}<a class="btn-link" href="${BASE}/taller/repuestos">Ver el depósito completo</a></div>` : ''}</div>`, `<span class="chips">${resumen}</span>`);
  }
  App.formularios.repSumar = f => { const id = f.dataset.caso; return UI.resolver(f, S.sumarRepuesto(id, UI.datos(f), yo()), { limpiar: `rep:${id}` }); };
  const avisar = async (pedido, texto) => { const r = await pedido; UI.toast(r.error || (typeof texto === 'function' ? texto(r) : texto), { tono: r.error ? '' : 'ok' }); };
  App.acciones.repReservar = el => avisar(S.reservarRepuesto(el.dataset.caso, el.dataset.id, yo()), r => `Reservado para esta reparación: ${r.toma}`);
  App.acciones.repTodo = el => avisar(S.reservarTodo(el.dataset.caso, yo()), r => U.plural(r.n || 0, 'repuesto reservado', 'repuestos reservados'));
  App.acciones.repLlego = el => avisar(S.recibirRepuestoTaller(el.dataset.caso, el.dataset.id, yo()), 'Llegada registrada');
  App.acciones.repSoltar = el => avisar(S.liberarRepuesto(el.dataset.caso, el.dataset.id, yo()), 'Listo: ya no cuenta para esta reparación');
  App.acciones.repPedir = el => {
    const c = S.caso(el.dataset.caso), r = c.taller.repuestos.find(x => x.id === el.dataset.id), k = `rep:${c.id}:ped`;
    UI.modal({ titulo: `Pedir ${r.pieza} × ${r.cantidad}`, cuerpo: () => {
      const a = App.borradores[k + ':a'] || 'hancolor';
      return `<form data-form="repPedir" data-caso="${c.id}" data-id="${r.id}" class="apilado">
        ${UI.opciones('a', [['hancolor', 'Garantía de HanColor', c.cobertura === 'garantia' ? 'Reclamo de garantía' : 'Se abre un caso enlazado'], ['compra', 'Comprarlo a HanColor', 'Lo ve en su portal y lo despacha'], ['proveedor', 'A otro proveedor', 'Queda anotado acá']], a, { leyenda: 'A quién se lo pedís', borrador: k + ':a', cambio: 'repDestino' })}
        ${a === 'compra' ? '<p class="ayuda">HanColor lo ve en su portal con la pieza, el modelo y la cantidad (sin datos del cliente ni precios) y carga la guía cuando lo despacha. Cuando llega, queda para esta reparación.</p>' : a === 'proveedor' ? `<label class="campo"><span>Proveedor</span><input name="proveedor" data-borrador="${k}:prov"></label><label class="campo"><span>Llegada estimada (opcional)</span><input type="date" name="eta" min="${hoy()}" data-borrador="${k}:eta"></label>`
    : `<label class="campo"><span>Falla, sin datos del cliente</span><textarea name="descripcion" rows="3" data-borrador="${k}:desc">${esc(diagnosticoActual(c))}</textarea></label><p class="ayuda">Desde ese caso se lo derivás a HanColor. Cuando registres la llegada, queda listo para esta reparación.</p>`}
        ${S.conCargoPendiente(c) ? `<p class="alerta t-aviso">${icono('alerta')}<span>Todavía no aprobaron el presupuesto. Si dicen que no, el repuesto queda en el depósito.</span></p>` : ''}
        ${ERROR}<button class="btn btn-p">Hacer el pedido</button></form>`;
    } });
  };
  App.cambios.repDestino = () => UI.refrescarModal();
  App.formularios.repPedir = async f => {
    const id = f.dataset.caso, d = UI.datos(f), r = d.a === 'compra' ? await S.pedirAHanColor(id, f.dataset.id, yo()) : await S.pedirRepuestoTaller(id, f.dataset.id, Object.assign({ diagnostico: diagnosticoActual(S.caso(id)) }, d), yo());
    if (r.error) return UI.fallo(f, r.error);
    UI.limpiar(`rep:${id}:ped`); UI.cerrarModal();
    UI.toast(r.numero ? `${r.numero} creado` : 'Pedido anotado', r.numero ? { href: `${BASE}/casos/${r.numero}`, enlace: 'Derivarlo a HanColor', ms: 8000, tono: 'ok' } : { tono: 'ok' });
    App.pintar();
  };

  /* ---------- 2 · Presupuesto ---------- */
  const CHIP_PRE = { pendiente: ['Sin respuesta', 'aviso'], aprobado: ['Aprobado', 'ok'], rechazado: ['No aprobado', 'peligro'], reemplazado: ['Reemplazado', 'neutro'] };
  App.lineasPresupuesto = p => App.tablaHTML(['Detalle', 'Cantidad', 'Precio', 'Subtotal'], p.lineas.map(x => ({ celdas: [`${esc(x.detalle)}<small>${S.TIPOS_LINEA[x.tipo]}</small>`, `<span class="mono">${num(x.cantidad)}${x.tipo === 'mano' ? ' h' : ''}</span>`, `<span class="mono">${usd(x.unitario)}</span>`, `<span class="mono">${usd(S.subtotal(x))}</span>`] }))
    .concat({ clase: 'total', celdas: ['<b>Total</b>', '', '', `<b class="mono">${usd(p.monto)}</b>`] }), { apilar: false });
  function mandadoHTML(c) {
    const p = c.taller.presupuesto, espera = c.estado === 'presupuesto' && p.respuesta === 'pendiente';
    const quien = p.respuesta === 'pendiente' ? `enviado ${U.hace(p.enviado)}, ${p.vence < hoy() ? '<span class="tarde">venció' : '<span>vale hasta'} el ${fecha(p.vence)}</span>` : `${p.respuesta === 'aprobado' ? 'aprobado' : p.respuesta === 'rechazado' ? 'no lo aprobó' : 'reemplazado por otra versión'}${p.quien ? ` por ${esc(p.quien)} el ${fecha(p.fecha)}` : ''}${p.nota ? ` · ${esc(p.nota)}` : ''}`;
    return `<div class="apilado"><p><b class="mono">${S.nombrePresupuesto(p)}</b> <small>${quien}</small></p>${App.lineasPresupuesto(p)}${p.condiciones ? `<p class="ayuda">${esc(p.condiciones)}</p>` : ''}
      <div class="acciones izq">${espera ? `<button type="button" class="btn btn-sm btn-p" data-accion="tallerRespuesta" data-caso="${c.id}" data-ok="1">Lo aprobó</button><button type="button" class="btn btn-sm" data-accion="tallerRespuesta" data-caso="${c.id}">No lo aprobó</button>` : ''}
        <button type="button" class="btn btn-sm btn-wa" data-accion="whatsapp" data-caso="${c.id}">${icono('whatsapp')}Mandar por WhatsApp</button><button type="button" class="btn btn-sm" data-accion="comprobante" data-caso="${c.id}" data-de="presupuesto">${icono('archivo')}Imprimir</button>
        ${enObra(c) && !c.taller.borrador ? `<button type="button" class="btn-link" data-accion="preEmpezar" data-caso="${c.id}">Hacer otra versión</button>` : ''}</div></div>`;
  }
  function editorHTML(c) {
    const b = c.taller.borrador, id = c.id;
    const celda = (l, i, campo, nombre, extra = '') => `<input class="${campo === 'detalle' ? '' : 'mono'}" value="${esc(l[campo])}" ${extra} data-entrada="preCelda" data-caso="${id}" data-linea="${l.id}" data-campo="${campo}" id="pre-${l.id}-${campo}" aria-label="${nombre}, renglón ${i + 1}">`;
    return `<div class="apilado pre-editor">
      <div class="pre-lineas"><div class="pre-fila pre-h"><span>Detalle</span><span>Cantidad</span><span>Precio (USD)</span><span>Subtotal</span><span></span></div>
        ${b.lineas.map((l, i) => `<div class="pre-fila"><span class="pre-d">${celda(l, i, 'detalle', 'Detalle', `${l.tipo === 'repuesto' ? 'list="rep-piezas"' : ''} placeholder="${l.tipo === 'otro' ? 'Ej.: flete, descuento' : ''}" autocomplete="off"`)}<small>${S.TIPOS_LINEA[l.tipo]}${l.tipo === 'mano' ? ', en horas' : ''}</small></span>
          <label class="pre-n"><span>${l.tipo === 'mano' ? 'Horas' : 'Cantidad'}</span>${celda(l, i, 'cantidad', 'Cantidad', 'type="number" min="0" step="0.5"')}</label><label class="pre-n"><span>Precio (USD)</span>${celda(l, i, 'unitario', 'Precio', `type="number" step="0.01"${l.tipo === 'otro' ? '' : ' min="0"'}`)}</label>
          <span class="mono" data-sub="${l.id}">${usd(S.subtotal(l))}</span><button type="button" class="btn-icono" data-accion="preQuitar" data-caso="${id}" data-linea="${l.id}" aria-label="Quitar el renglón ${i + 1}">${icono('no')}</button></div>`).join('') || '<p class="nada">Sin renglones todavía.</p>'}</div>
      <div class="acciones izq">${Object.entries(S.TIPOS_LINEA).map(([k, n]) => `<button type="button" class="btn btn-sm" data-accion="preSumar" data-caso="${id}" data-tipo="${k}">${icono('mas')}${n}</button>`).join('')}${c.taller.repuestos.some(r => r.estado !== 'liberado') ? `<button type="button" class="btn-link" data-accion="preRepuestos" data-caso="${id}">Traer los repuestos de arriba</button>` : ''}</div>
      <div class="pre-pie"><label class="campo crece"><span>Condiciones</span><input value="${esc(b.condiciones)}" data-entrada="preCelda" data-caso="${id}" data-campo="condiciones" id="pre-cond"></label><label class="campo corto"><span>Vale (días)</span><input type="number" min="1" max="90" value="${esc(b.validez)}" data-entrada="preCelda" data-caso="${id}" data-campo="validez" id="pre-vale"></label><p class="pre-total">Total <b class="mono" data-total>${usd(S.totalPresupuesto(b.lineas))}</b></p></div>
      ${ERROR}<div class="fin"><button type="button" class="btn-link" data-accion="preDescartar" data-caso="${id}">Descartar</button><button type="button" class="btn btn-p" data-accion="preMandar" data-caso="${id}">${icono('whatsapp')}Mandar al cliente</button></div></div>`;
  }
  function presupuestoHTML(c) {
    const t = c.taller, garantia = c.cobertura === 'garantia', p = t.presupuesto;
    const viejas = t.presupuestos.filter(v => v.version !== p.version).reverse();
    const partes = [];
    if (t.borrador) partes.push(editorHTML(c));
    if (p) partes.push(t.borrador ? `<details class="plegable"><summary>Último enviado: ${S.nombrePresupuesto(p)} · ${usd(p.monto)} · ${CHIP_PRE[p.respuesta][0].toLowerCase()}</summary><div class="plegable-c">${mandadoHTML(c)}</div></details>` : mandadoHTML(c));
    if (!p && !t.borrador) partes.push(enObra(c) ? `<div class="pre-vacio"><p>${garantia ? 'La reparación está en garantía: no hace falta presupuesto.' : 'Sumá la mano de obra, los repuestos y otros gastos. Se manda por WhatsApp o impreso.'}</p><button type="button" class="btn${garantia ? '' : ' btn-p'}" data-accion="preEmpezar" data-caso="${c.id}">${garantia ? 'Armarlo igual' : 'Armar el presupuesto'}</button></div>` : '<p class="nada">No se hizo presupuesto.</p>');
    if (viejas.length) partes.push(`<details class="plegable"><summary>Otras versiones (${viejas.length})</summary><ul class="lista plegable-c">${viejas.map(v => `<li><div><b class="mono">${S.nombrePresupuesto(v)}</b> · ${usd(v.monto)}<small>${fecha(v.enviado)} · ${esc(v.lineas.map(S.textoLinea).join(', '))}</small></div>${chip(...CHIP_PRE[v.respuesta])}</li>`).join('')}</ul></details>`);
    return bloque('tal-presupuesto', 'Presupuesto', `<div class="apilado">${partes.join('')}</div>`, t.borrador ? chip('Borrador', 'neutro') : p ? chip(...CHIP_PRE[p.respuesta]) : '');
  }
  App.entradas.preCelda = el => {
    const { caso, linea, campo } = el.dataset, total = S.editarPresupuesto(caso, linea || '', campo, el.value), zona = el.closest('.pre-editor');
    if (linea) { const l = S.caso(caso).taller.borrador.lineas.find(x => x.id === linea), s = $(`[data-sub="${linea}"]`, zona); if (l && s) s.textContent = usd(S.subtotal(l)); }
    UI.$$('[data-total]').forEach(x => { x.textContent = usd(total); });
  };
  App.acciones.preEmpezar = el => { const r = S.empezarPresupuesto(el.dataset.caso, yo()); if (r.error) UI.toast(r.error); };
  App.acciones.preSumar = el => { const r = S.lineaPresupuesto(el.dataset.caso, 'sumar', el.dataset.tipo); if (r.error) UI.toast(r.error); };
  App.acciones.preQuitar = el => { S.lineaPresupuesto(el.dataset.caso, 'quitar', el.dataset.linea); };
  App.acciones.preRepuestos = el => { S.lineaPresupuesto(el.dataset.caso, 'repuestos'); };
  App.acciones.preDescartar = el => { S.lineaPresupuesto(el.dataset.caso, 'descartar'); };
  App.acciones.preMandar = async el => {
    const id = el.dataset.caso, r = await S.presupuestar(id, { diagnostico: diagnosticoActual(S.caso(id)) }, yo()), zona = document.getElementById('tal-presupuesto');
    if (r.error) { if (zona) { UI.fallo(zona, r.error); zona.scrollIntoView({ block: 'nearest' }); } else UI.toast(r.error); return; }
    UI.limpiar('tal:' + id);
    App.pintar();
    /* Lo que sigue es mandárselo: se abre el WhatsApp con los renglones y el total */
    App.acciones.whatsapp({ dataset: { caso: id } });
  };

  /* ---------- 3 · Quién hizo la reparación ---------- */
  function reparacionHTML(c) {
    const t = c.taller, puede = ['repuesto', 'reparacion', 'prueba'].includes(c.estado), usables = t.repuestos.filter(r => ['reservado', 'llego'].includes(r.estado)), k = `ra:${c.id}`;
    const tabla = t.reparaciones.length ? App.tablaHTML(['Fecha', 'Técnico', 'Horas', 'Qué hizo', 'Repuestos que usó'], t.reparaciones.map(r => ({ celdas: [fecha(r.fecha), `<b>${esc(S.nombreTecnico(r.tecnicoId))}</b>`, `<span class="mono">${num(r.horas)}</span>`, `<span class="det">${esc(r.trabajo)}</span><small>lo anotó ${esc(r.anoto)}</small>`, S.repuestosDe(c, r).map(x => `${esc(x.pieza)} × ${x.cantidad}`).join('<br>') || '<span class="tenue">Ninguno</span>'] })))
      : `<p class="nada">${puede ? 'Todavía no figura quién hizo la reparación.' : 'Se anota cuando empieza la reparación.'}</p>`;
    const form = puede ? `<form data-form="repAnotar" data-caso="${c.id}" class="apilado rep-anotar">
        <div class="grilla"><label class="campo"><span>Técnico que reparó</span><select name="tecnico" data-borrador="${k}:t">${UI.select([['', 'Elegí el técnico'], ...S.tecnicos().map(x => [x.id, x.nombre])], c.tecnicoId)}</select></label><label class="campo"><span>Fecha</span><input type="date" name="fecha" min="${t.ingreso.slice(0, 10)}" max="${hoy()}" value="${hoy()}" data-borrador="${k}:f"></label><label class="campo"><span>Horas</span><input name="horas" inputmode="decimal" placeholder="Ej.: 2,5" data-borrador="${k}:h"></label></div>
        <label class="campo"><span>Qué hizo</span><textarea name="trabajo" rows="2" data-borrador="${k}:q" placeholder="Ej.: cambió la placa y calibró el carro"></textarea></label>
        ${usables.length ? UI.casillas('repuestos', usables.map(r => [r.id, `${r.pieza} × ${r.cantidad}`]), { leyenda: 'Repuestos que usó: se descuentan del depósito', borrador: `${k}:r`, marcadas: usables.map(r => r.id) }) : ''}
        ${ERROR}<button class="btn${t.reparaciones.length ? '' : ' btn-p'}">Anotar la reparación</button></form>` : '';
    const total = t.reparaciones.reduce((n, r) => n + r.horas, 0);
    return bloque('tal-reparacion', 'Quién hizo la reparación', `<div class="apilado">${tabla}${form}</div>`, t.reparaciones.length ? `<small><b>${esc(S.reparadores(c).join(' y '))}</b> · ${num(total)} h</small>` : '');
  }
  App.formularios.repAnotar = f => {
    const id = f.dataset.caso;
    return UI.resolver(f, S.anotarReparacion(id, Object.assign(UI.datos(f), { repuestos: new FormData(f).getAll('repuestos') }), yo()), { limpiar: `ra:${id}`, toast: 'Quedó anotado quién reparó', toastOpc: { tono: 'ok' } });
  };

  App.tallerSecciones = c => repuestosHTML(c) + presupuestoHTML(c) + reparacionHTML(c);
  /* Ficha del equipo: cada reparación de taller, con su técnico */
  App.reparacionesEquipo = id => {
    const filas = S.casosEquipo(id).filter(c => c.taller).flatMap(c => c.taller.reparaciones.map(r => ({ c, r }))).sort((a, b) => b.r.fecha.localeCompare(a.r.fecha));
    return App.seccionHTML('Reparaciones en el taller', App.tablaHTML(['Fecha', 'Técnico', 'Qué hizo', 'Repuestos', 'Horas', 'Caso'], filas.map(({ c, r }) => ({ celdas: [fecha(r.fecha), `<b>${esc(S.nombreTecnico(r.tecnicoId))}</b>`, esc(r.trabajo), S.repuestosDe(c, r).map(x => `${esc(x.pieza)} × ${x.cantidad}`).join(', ') || '—', `<span class="mono">${num(r.horas)}</span>`, `<a class="mono" href="${BASE}/casos/${c.numero}">${c.numero}</a>`] })), { vacio: 'Este equipo no pasó por el taller.' }));
  };

  /* ---------- Depósito: repuestos en stock ---------- */
  let buscado = '';
  App.tabsTaller = activa => `<nav class="pestanas" aria-label="Taller">${[['', 'Equipos', S.enTaller().length], ['repuestos', 'Depósito de repuestos', S.stockBajo().length]].map(([k, t, n]) => `<a href="${BASE}/taller${k ? '/' + k : ''}"${k === activa ? ' aria-current="page"' : ''}>${t}${n ? ` <span class="mono${k ? ' tarde' : ''}">${n}</span>` : ''}</a>`).join('')}</nav>`;
  const viniendo = p => p.estado === 'pedido' || p.estado === 'despachado';
  const enCamino = x => S.db.reposiciones.filter(p => p.stockId === x.id && viniendo(p));
  const modelos = x => (x.modelos.length ? x.modelos.map(esc).join(', ') : 'Todos los modelos');
  const tablaStock = () => {
    const q = U.clave(buscado), lista = S.db.stock.filter(x => !q || [x.pieza, x.ubicacion, ...x.modelos].some(v => U.clave(v).includes(q))).sort((a, b) => a.pieza.localeCompare(b.pieza));
    return App.tablaHTML(['Repuesto', 'Dónde está', 'En stock', 'Reservado', 'Disponible', 'Mínimo', 'Precio', ''], lista.map(x => {
      const libre = S.disponible(x), rs = S.reservas(x.id), bajo = libre < x.minimo;
      return { clase: bajo ? 'mal' : '', celdas: [`<b>${esc(x.pieza)}</b><small>${modelos(x)}</small>`, esc(x.ubicacion), `<span class="mono">${x.cantidad}</span>`, rs.length ? rs.map(r => `<a class="mono" href="${BASE}/casos/${r.caso.numero}">${r.caso.numero}</a> × ${r.cantidad}`).join('<br>') : '<span class="tenue">—</span>', `<b class="mono${bajo ? ' tarde' : ''}">${libre}</b>`, `<span class="mono">${x.minimo}</span>`, `<span class="mono">${x.precio ? usd(x.precio) : '—'}</span>`,
        `<span class="acciones"><button type="button" class="btn btn-sm" data-accion="stockAjustar" data-id="${x.id}">Ajustar</button>${enCamino(x).length ? '' : `<button type="button" class="btn btn-sm${bajo ? ' btn-p' : ''}" data-accion="stockReponer" data-id="${x.id}">Reponer</button>`}</span>`] };
    }), { vacio: 'Ningún repuesto coincide con la búsqueda.' });
  };
  App.stockHTML = () => {
    const bajos = S.stockBajo(), sinPedir = bajos.filter(x => !enCamino(x).length), camino = S.db.reposiciones.filter(viniendo).sort((a, b) => (a.eta || '9').localeCompare(b.eta || '9'));
    const reservadas = S.db.stock.reduce((n, x) => n + x.cantidad - S.disponible(x), 0), dato = (n, t, alerta) => `<div class="dato${alerta && n ? ' dato-alerta' : ''}"><b class="mono">${n}</b><span>${t}</span></div>`;
    return App.cabeceraPagina('Taller', 'Qué repuestos hay en el depósito, cuáles están reservados y cuáles hay que pedir.', `<button type="button" class="btn btn-p" data-accion="stockNuevo">${icono('mas')}Sumar un repuesto</button>`) + App.tabsTaller('repuestos') +
      `<div class="datos taller-n">${dato(S.db.stock.length, 'repuestos distintos')}${dato(S.db.stock.reduce((n, x) => n + x.cantidad, 0), 'unidades en stock')}${dato(reservadas, 'reservadas para reparaciones')}${dato(bajos.length, 'por debajo del mínimo', true)}</div>` +
      (sinPedir.length || camino.length ? App.seccionHTML('Para reponer', `<ul class="lista">${sinPedir.map(x => `<li><div><b>${esc(x.pieza)}</b><small>${modelos(x)} · disponibles ${S.disponible(x)}, mínimo ${x.minimo}</small></div><button type="button" class="btn btn-sm btn-p" data-accion="stockReponer" data-id="${x.id}">Hacer el pedido</button></li>`).join('')}
        ${camino.map(p => { const x = S.stockDe(p.stockId); return `<li><div><b>${esc(x.pieza)} × ${p.cantidad}</b><small>${modelos(x)} · pedido a ${esc(p.proveedor)} ${U.hace(p.pedido)}${p.casoId ? ` para ${esc(p.casoId)}` : ''}${p.estado === 'despachado' ? ` · despachado, guía ${esc(p.guia)}` : ''}${p.eta ? ` · llega ${U.dia(p.eta)}${p.eta < hoy() ? ', atrasado' : ''}` : ''}</small></div><button type="button" class="btn btn-sm" data-accion="stockLlego" data-id="${p.id}">Llegó</button></li>`; }).join('')}</ul>`) : '') +
      App.seccionHTML('Depósito', `<div class="filtros"><label class="campo crece"><span>Buscar</span><input type="search" id="q-stock" value="${esc(buscado)}" data-entrada="stockQ" placeholder="Repuesto, modelo o ubicación"></label></div><div id="res-stock">${tablaStock()}</div>`, `<span class="solo">${icono('candado')}Solo Ricser</span>`);
  };
  App.entradas.stockQ = el => { buscado = el.value; $('#res-stock').innerHTML = tablaStock(); };
  const campo = (name, t, o = {}) => `<label class="campo"><span>${t}</span><input name="${name}" type="${o.type || 'text'}" value="${esc(o.value == null ? '' : o.value)}" ${o.extra || ''} placeholder="${esc(o.ph || '')}"></label>`;
  App.acciones.stockAjustar = el => {
    const x = S.stockDe(el.dataset.id);
    UI.modal({ titulo: `Ajustar ${x.pieza}`, cuerpo: () => `<form data-form="stockAjustar" data-id="${x.id}" class="apilado"><p class="ayuda">${modelos(x)}</p>
      <div class="grilla">${campo('cantidad', 'Hay en stock', { type: 'number', value: x.cantidad, extra: 'min="0"' })}${campo('minimo', 'Mínimo a tener', { type: 'number', value: x.minimo, extra: 'min="0"' })}</div>
      <div class="grilla">${campo('ubicacion', 'Dónde está', { value: x.ubicacion })}${campo('precio', 'Precio al cliente (USD)', { type: 'number', value: x.precio || '', extra: 'min="0" step="0.01"' })}</div>
      ${campo('motivo', 'Por qué cambia la cantidad', { ph: 'Ej.: conteo, compra, rotura', extra: 'list="stock-motivos"' })}<datalist id="stock-motivos">${['Conteo', 'Compra', 'Rotura', 'Devolución'].map(m => `<option value="${m}">`).join('')}</datalist>
      ${ERROR}<button class="btn btn-p">Guardar</button></form>` });
  };
  App.formularios.stockAjustar = f => UI.resolver(f, S.ajustarStock(f.dataset.id, UI.datos(f), yo()), { cerrar: true, toast: 'Stock actualizado' });
  App.acciones.stockReponer = el => {
    const x = S.stockDe(el.dataset.id);
    UI.modal({ titulo: `Pedir ${x.pieza}`, cuerpo: () => `<form data-form="stockReponer" data-id="${x.id}" class="apilado"><p class="ayuda">Para el depósito: hay ${S.disponible(x)} disponibles y el mínimo es ${x.minimo}.</p>
      <div class="grilla">${campo('cantidad', 'Cuántos pedís', { type: 'number', value: Math.max(1, x.minimo * 2 - S.disponible(x)), extra: 'min="1"' })}${campo('proveedor', 'A quién', { value: 'HanColor' })}</div>
      ${campo('eta', 'Llegada estimada (opcional)', { type: 'date', extra: `min="${hoy()}"` })}${ERROR}<button class="btn btn-p">Hacer el pedido</button></form>` });
  };
  App.formularios.stockReponer = f => UI.resolver(f, S.reponerStock(f.dataset.id, UI.datos(f), yo()), { cerrar: true, toast: 'Pedido anotado', toastOpc: { tono: 'ok' } });
  App.acciones.stockLlego = el => { const p = S.db.reposiciones.find(y => y.id === el.dataset.id); avisar(S.llegoReposicion(el.dataset.id, yo()), p && p.casoId ? `Llegó: queda para ${p.casoId}` : 'Entró al depósito'); };
  App.acciones.stockNuevo = () => UI.modal({ titulo: 'Sumar un repuesto al depósito', cuerpo: () => `<form data-form="stockNuevo" class="apilado">
      ${campo('pieza', 'Repuesto', { extra: 'list="stock-piezas"' })}${piezasLista('stock-piezas')}${campo('modelos', 'Para qué modelos, separados por coma (vacío: todos)', { ph: 'Ej.: DTF UV 30 cm, DTF UV 60 cm' })}
      <div class="grilla">${campo('cantidad', 'Cantidad', { type: 'number', value: 0, extra: 'min="0"' })}${campo('minimo', 'Mínimo a tener', { type: 'number', value: 0, extra: 'min="0"' })}</div>
      <div class="grilla">${campo('ubicacion', 'Dónde está', { ph: 'Ej.: Estante A1' })}${campo('precio', 'Precio al cliente (USD)', { type: 'number', extra: 'min="0" step="0.01"' })}</div>
      ${ERROR}<button class="btn btn-p">Sumar al depósito</button></form>` });
  App.formularios.stockNuevo = f => UI.resolver(f, S.agregarStock(UI.datos(f), yo()), { cerrar: true, toast: 'Repuesto sumado', toastOpc: { tono: 'ok' } });
})();
