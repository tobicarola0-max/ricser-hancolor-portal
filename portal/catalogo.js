/* Fotos y ficha pública de los equipos HanColor. Es información de producto: no tiene nada de ningún cliente.
   TODO: confirmar con Ricser las especificaciones de los modelos que no las tienen (no se inventan). */
import { U } from './util.js';

export const Catalogo = (() => {
  const AE = '/assets/equipos/';
  const m = (id, nombre, modelo, vistas = 1, extra = {}) => Object.assign({ id, nombre: `${nombre} ${modelo}`.trim(), thumb: `${AE}thumbs/${id}.webp`,
    fotos: Array.from({ length: vistas }, (_, i) => `${AE}${id}${i ? '-' + (i + 1) : ''}.webp`), specs: [], materiales: [] }, extra);

  const lista = [
    m('cama-plana-uv-2513', 'Cama plana UV', '2513', 1, {
      fotos: [`${AE}cama-plana-uv-2513.webp`, `${AE}cama-plana-uv-2513-frente.webp`],
      specs: [['Medidas', '4535 × 2175 × 1600 mm'], ['Cabezales', '4 Ricoh 6ta generación'], ['Altura máxima de impresión', '15 cm'], ['Succión', 'Cinco áreas independientes'], ['Sistema', 'Levitación magnética + rejilla metálica']],
      materiales: [['Cuero', 'cuero'], ['Cerámica', 'ceramica'], ['PVC símil mármol', 'pvc-marmol'], ['Metal para señalización', 'metal'], ['Acrílico', 'acrilico'], ['Vidrio', 'vidrio'], ['Madera / MDF', 'madera-mdf']].map(([n, f]) => ({ n, img: `/assets/materiales/${f}.webp` })),
    }),
    m('cama-plana-uv-6090', 'Cama plana UV', '6090'), m('a3-uv', 'Impresora UV', 'A3'), m('dtf-uv-60', 'DTF UV', '60 cm', 2), m('dtf-uv-30', 'DTF UV', '30 cm', 2),
    m('dtf-textil-6', 'DTF Textil', '6 cabezales', 2), m('dtf-textil-4', 'DTF Textil', '4 cabezales'), m('dtf-h3070-4', 'DTF', 'H3070-4'), m('dtg-1-estacion', 'DTG', '1 estación'), m('dtg-2-estaciones', 'DTG', '2 estaciones'), m('dtg', 'DTG', ''),
    m('hibrida-uv', 'Híbrida UV', ''), m('plotter-uv', 'Plotter UV', '', 3), m('plotter-uv-32', 'Plotter UV', '3,2 m'), m('plotter-1-cabezal', 'Plotter', '1 cabezal'), m('plotter-2-cabezales', 'Plotter', '2 cabezales'), m('plotter-8-cabezales', 'Plotter', '8 cabezales'),
    m('plotter-subli-4', 'Plotter de sublimación', '4 cabezales'), m('plotter-corte', 'Plotter de corte', 'Skycut', 3), m('cortadora-laser', 'Cortadora láser', '1,60 × 2,50'), m('cortadoras-skycut', 'Cortadoras', 'Skycut', 4),
    m('mesa-corte-1625', 'Mesa de corte', '1625'), m('mesa-corte-6090', 'Mesa de corte', '6090'), m('mesa-corte-1x070', 'Mesa de corte', '1 × 0,70'), m('mesas-corte-skycut', 'Mesas de corte', 'Skycut', 2),
    m('calandra-1726', 'Calandra', '1726'), m('plancha-doble-neumatica', 'Plancha doble', 'Neumática', 3),
  ];

  const porId = Object.fromEntries(lista.map(x => [x.id, x]));
  /* Un equipo importado no trae foto: se busca por el nombre del modelo */
  const porModelo = modelo => lista.find(x => U.clave(x.nombre) === U.clave(modelo));
  const de = equipo => (equipo ? porId[equipo.foto] || porModelo(equipo.modelo) || null : null);

  return { lista, porId, porModelo, de };
})();
