import type { Metadata } from 'next';
import { FormRecuperar } from '@/componentes/Formularios';
import Publico from '@/componentes/Publico';

export const metadata: Metadata = { title: 'Cambiar la clave' };

export default async function Recuperar({ searchParams }: { searchParams: Promise<{ vencido?: string }> }) {
  const { vencido } = await searchParams;
  return (
    <Publico><section className="entrada-ingreso solo-una" aria-labelledby="rec-t">
      <h1 id="rec-t">Cambiar la clave</h1>
      <p className="ayuda">Te mandamos un enlace a tu mail para elegir una nueva. Si no te llega, pedísela a Ricser por WhatsApp.</p>
      {vencido ? <p className="alerta t-aviso"><span>Ese enlace venció o ya se usó. Pedí uno nuevo.</span></p> : null}
      <FormRecuperar />
    </section></Publico>
  );
}
