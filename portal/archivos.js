/* Antes de subir: las fotos se achican y se vuelven a escribir, y los videos se copian sin su ubicación.
   Las cámaras guardan dentro del archivo las coordenadas de dónde se sacó: sin este paso, HanColor podría saber la
   dirección del cliente mirando los datos de una foto. De paso, una foto de 8 MB queda en menos de 1. */
const LADO = 2200;

async function reescribirFoto(f) {
  let img;
  try { img = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch { return null; } // formato que este navegador no abre (por ejemplo HEIC en Windows)
  const k = Math.min(1, LADO / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); // un PNG transparente no queda negro
  x.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.84));
}

/* Coordenadas en los videos de iPhone y Android: un texto del estilo +34.6037-058.3816+025.000/ */
const COORDENADAS = /[+-]\d{2}\.\d{3,8}[+-]\d{3}\.\d{3,8}(?:[+-]\d+(?:\.\d+)?)?\//g;
async function sinUbicacion(f) {
  const b = new Uint8Array(await f.arrayBuffer()), texto = new TextDecoder('latin1');
  for (let i = 0; i < b.length; i += 4194304 - 64) {
    for (const m of texto.decode(b.subarray(i, i + 4194304)).matchAll(COORDENADAS)) for (let j = 0; j < m[0].length; j++) { const p = i + m.index + j; if (b[p] >= 48 && b[p] <= 57) b[p] = 48; }
  }
  return new Blob([b], { type: f.type });
}

export async function prepararArchivo(f) {
  if (f.type.startsWith('image/')) { const b = await reescribirFoto(f); return b ? { archivo: b } : { error: 'Ese formato de foto no se puede abrir acá. Mandala como JPG o sacale una captura.' }; }
  if (f.type.startsWith('video/')) return { archivo: await sinUbicacion(f) };
  return { archivo: f };
}

/* Sube con el enlace firmado. Devuelve '' si salió bien o el motivo. XMLHttpRequest porque fetch no informa el avance */
export const subir = (url, f, alAvanzar) => new Promise(ok => {
  const x = new XMLHttpRequest();
  x.open('PUT', url);
  x.setRequestHeader('content-type', f.type);
  x.setRequestHeader('cache-control', 'max-age=3600');
  x.upload.onprogress = e => { if (e.lengthComputable) alAvanzar(e.loaded / e.total); };
  x.onload = () => ok(x.status >= 200 && x.status < 300 ? '' : x.status === 413 ? 'Supera el tamaño máximo.' : x.status === 415 || /mime/i.test(x.responseText) ? 'Ese formato no se admite.' : 'Probá de nuevo.');
  x.onerror = () => ok('Se cortó la conexión: probá de nuevo.');
  x.send(f);
});
