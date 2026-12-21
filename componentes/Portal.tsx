'use client';
/* Monta el portal en la página. Desde acá manda el código de portal/: React solo pone el lugar y los datos. */
import { useEffect, useRef, useState } from 'react';
import type { Entrega } from '@/servidor/datos';
import type { Sesion } from '@/servidor/permisos';

export default function Portal({ sesion, entrega }: { sesion: Sesion; entrega: Entrega }) {
  const raiz = useRef<HTMLDivElement>(null), [fallo, setFallo] = useState(false);
  useEffect(() => {
    import('@/portal/arranque.js').then(m => m.arrancar(raiz.current, sesion, entrega)).catch(e => { console.error(e); setFallo(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      {fallo ? <div className="sin-programa" style={{ opacity: 1 }}><h1>No pudimos abrir el portal</h1><p>Recargá la página. Si sigue igual, avisanos.</p></div> : null}
      <div ref={raiz} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: '<header class="top"><span class="marca"><img src="/assets/marca/ricser-logo-blanco.webp" alt="Ricser" width="720" height="181"></span></header><main id="vista"><p class="cargando abriendo" role="status"><span></span>Abriendo el portal…</p></main>' }} />
      <noscript><p style={{ padding: 24 }}>El portal necesita JavaScript.</p></noscript>
    </>
  );
}
