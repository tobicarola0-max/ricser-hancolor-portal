'use client';
/* El recorrido ya viene dibujado del servidor: acá solo se pone en movimiento. */
import { useEffect, useRef } from 'react';
import { Recorrido } from '@/portal/recorrido.js';

export default function Recuadro({ html }: { html: string }) {
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const activar = () => { if (caja.current) Recorrido.activar(caja.current); };
    activar();
    window.addEventListener('resize', activar);
    return () => window.removeEventListener('resize', activar);
  }, [html]);
  return <div ref={caja} dangerouslySetInnerHTML={{ __html: html }} />;
}
