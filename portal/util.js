/* Formato y utilidades. Sin estado. Lo usan el navegador y el servidor.
   Toda la aplicación trabaja con la hora de Argentina (UTC−3 todo el año), esté donde esté quien la mira: el servidor corre
   en UTC y HanColor entra desde China. Una fecha sin zona, "2026-12-17T15:00:00", es siempre hora argentina. */
export const U = (() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const CORRIMIENTO = 3 * 36e5, CON_ZONA = /(?:Z|[+-]\d\d:?\d\d)$/;
  const aFecha = v => (v instanceof Date ? v : new Date(String(v).length === 10 ? `${v}T12:00:00-03:00` : CON_ZONA.test(v) ? v : `${v}-03:00`));
  /* Corre el reloj para leer la hora argentina con los métodos getUTC…, sin depender de la zona de la máquina */
  const ar = v => new Date(aFecha(v).getTime() - CORRIMIENTO);
  const real = x => new Date(x.getTime() + CORRIMIENTO);
  const iso = d => ar(d).toISOString().slice(0, 19);
  const fecha = v => { if (!v) return '—'; const d = ar(v); return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`; };
  const hora = v => { const d = ar(v); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const fechaHora = v => (v ? `${fecha(v)} ${hora(v)}` : '—');
  const fechaHoraSeg = v => `${fecha(v)} ${hora(v)}:${pad(ar(v).getUTCSeconds())}`;
  /* Meses como "2026-12" */
  const mesActual = () => iso(new Date()).slice(0, 7);
  const sumarMeses = (mes, n) => { const [y, m] = mes.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; };
  const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const DIAS_LARGO = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const MESES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const dia = v => { if (!v) return 'Sin fecha'; const d = ar(v); return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`; };
  const diaLargo = v => { const d = ar(v); return `${DIAS_LARGO[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES_LARGO[d.getUTCMonth()]}`; };
  const diasEntre = (a, b) => (aFecha(b) - aFecha(a)) / 864e5;
  const digitos = s => String(s || '').replace(/\D/g, '');
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const clave = s => norm(s).replace(/[^a-z0-9]/g, '');
  const num = n => Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 1 });
  /* Entero sin decimales; si tiene centavos, siempre dos: USD 290,50 */
  const usd = n => { const v = Math.round(Number(n || 0) * 100) / 100; return `USD ${v.toLocaleString('es-AR', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`; };
  const plural = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;
  const tamano = b => (!b ? '' : b > 1048576 ? `${num(b / 1048576)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  /* "hace 3 h", "hace 2 días" */
  const hace = v => {
    const min = (Date.now() - aFecha(v)) / 60000;
    if (min < 1) return 'recién';
    if (min < 60) return `hace ${Math.round(min)} min`;
    if (min < 1440) return `hace ${Math.round(min / 60)} h`;
    const d = Math.floor(min / 1440);
    return d === 1 ? 'hace 1 día' : `hace ${d} días`;
  };
  /* "hoy a las 22:00", "mañana a las 09:00", "lun 15 dic a las 10:00" */
  const cuando = v => {
    const d = aFecha(v), n = Math.floor(ar(d) / 864e5) - Math.floor(ar(new Date()) / 864e5);
    return `${n === 0 ? 'hoy' : n === 1 ? 'mañana' : dia(d)} a las ${hora(d)}`;
  };
  /* 1.5 → "1 h 30 min" */
  const horasTexto = h => {
    if (h == null) return '—';
    const min = Math.round(h * 60);
    if (min < 60) return `${min} min`;
    return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
  };

  /* Horario de atención de Ricser: lunes a viernes de 9 a 18. TODO: confirmar con Ricser (incluye feriados). */
  const HORARIO = { desde: 9, hasta: 18, texto: 'lunes a viernes de 9 a 18' };
  const habil = d => { const n = ar(d).getUTCDay(); return n >= 1 && n <= 5; };
  const enHorario = d => { const h = ar(d).getUTCHours(); return habil(d) && h >= HORARIO.desde && h < HORARIO.hasta; };
  const proximaApertura = v => {
    const x = ar(v);
    if (x.getUTCHours() >= HORARIO.hasta) x.setUTCDate(x.getUTCDate() + 1);
    x.setUTCHours(HORARIO.desde, 0, 0, 0);
    while (!habil(real(x))) x.setUTCDate(x.getUTCDate() + 1);
    return real(x);
  };
  /* Minutos dentro del horario de atención entre dos momentos: así se mide la respuesta de Coordinación */
  function minutosHabiles(a, b) {
    let t = ar(a).getTime();
    const fin = ar(b).getTime();
    let total = 0;
    while (t < fin) {
      const dia0 = Math.floor(t / 864e5) * 864e5, n = new Date(t).getUTCDay();
      if (n >= 1 && n <= 5) total += Math.max(0, Math.min(fin, dia0 + HORARIO.hasta * 36e5) - Math.max(t, dia0 + HORARIO.desde * 36e5));
      t = dia0 + 864e5;
    }
    return total / 60000;
  }
  /* Suma minutos de atención a un momento */
  function sumarMinutosHabiles(desde, minutos) {
    let d = new Date(aFecha(desde)), resto = minutos;
    for (let i = 0; i < 400 && resto > 0; i++) {
      if (!enHorario(d)) { d = proximaApertura(d); continue; }
      const c = ar(d); c.setUTCHours(HORARIO.hasta, 0, 0, 0);
      const cierra = real(c), libre = (cierra - d) / 60000;
      if (resto <= libre) return new Date(d.getTime() + resto * 60000);
      resto -= libre;
      d = cierra;
    }
    return d;
  }

  /* WhatsApp: en Argentina el número va con 54 9 + característica + número, sin 0 ni 15 */
  const waNumero = tel => { const d = digitos(tel); return d.startsWith('54') ? d : '549' + d.replace(/^0/, ''); };
  /* Sin número, WhatsApp abre el mensaje y deja elegir el chat o el grupo */
  const waLink = (tel, texto) => `https://wa.me/${tel ? waNumero(tel) : ''}?text=${encodeURIComponent(texto)}`;

  /* Hora en China (Asia/Shanghai, UTC+8 todo el año). Jornada supuesta: lunes a viernes de 9 a 18 hora de China, a confirmar con HanColor. */
  const CHINA = { desde: 9, hasta: 18, texto: 'lunes a viernes de 9 a 18, hora de China' };
  function horaChina() {
    const ch = new Date(Date.now() + 8 * 36e5), [dow, h, m] = [ch.getUTCDay(), ch.getUTCHours(), ch.getUTCMinutes()];
    const laborable = dow >= 1 && dow <= 5, abierto = laborable && h >= CHINA.desde && h < CHINA.hasta;
    let abre = null;
    if (!abierto) {
      let minutos, dd = dow;
      if (laborable && h < CHINA.desde) minutos = (CHINA.desde - h) * 60 - m;
      else {
        minutos = (24 - h) * 60 - m + CHINA.desde * 60;
        dd = (dow + 1) % 7;
        while (dd === 0 || dd === 6) { minutos += 1440; dd = (dd + 1) % 7; }
      }
      abre = new Date(Date.now() + minutos * 60000);
    }
    return { texto: `${pad(h)}:${pad(m)}`, dia: DIAS[dow], enHorario: abierto, abre };
  }

  return { esc, pad, aFecha, iso, mesActual, sumarMeses, fecha, hora, fechaHora, fechaHoraSeg, dia, diaLargo, MESES, MESES_LARGO, diasEntre, digitos, norm, clave, num, usd, plural, tamano, hace, cuando, horasTexto,
    HORARIO, enHorario, proximaApertura, minutosHabiles, sumarMinutosHabiles, waNumero, waLink, CHINA, horaChina };
})();
