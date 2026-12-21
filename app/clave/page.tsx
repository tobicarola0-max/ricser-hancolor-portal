import type { Metadata } from 'next';
import Link from 'next/link';
import { FormClave } from '@/componentes/Formularios';
import Publico from '@/componentes/Publico';
import { leerSesion } from '@/servidor/sesion';

export const metadata: Metadata = { title: 'Elegí tu clave', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

export default async function Clave({ searchParams }: { searchParams: Promise<{ token_hash?: string; type?: string }> }) {
  const { token_hash, type } = await searchParams, sesion = token_hash ? null : await leerSesion();
  return (
    <Publico><section className="entrada-ingreso solo-una" aria-labelledby="cla-t">
      <h1 id="cla-t">Elegí tu clave</h1>
      {token_hash || sesion
        ? <><p className="ayuda">{sesion ? `Hola, ${sesion.nombre.split(' ')[0]}. ` : ''}Con esta clave y tu mail vas a entrar al portal.</p><FormClave token={token_hash ?? ''} tipo={type ?? 'recovery'} /></>
        : <><p className="alerta t-aviso"><span>Para elegir una clave necesitás abrir el enlace que te mandamos.</span></p><Link className="btn btn-p" href="/recuperar">Pedir un enlace</Link></>}
    </section></Publico>
  );
}
