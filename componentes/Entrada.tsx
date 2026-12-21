/* Pantalla de entrada: seguimiento sin cuenta (el camión) y el ingreso para quien tiene una. */
import Recuadro from './Recuadro';
import { FormIngreso } from './Formularios';
import { faltantes } from '@/servidor/config';
import type { Seguimiento } from '@/servidor/seguimiento';

export const Camion = () => <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h11v10H3zM14 10h4l3 3v3h-7" /><circle cx="7" cy="17" r="2" /><circle cx="17" cy="17" r="2" /></svg>;

const MENSAJE = {
  'no-existe': (c: string) => `No encontramos "${c}". Revisá el número: es el que te pasamos por WhatsApp, por ejemplo CASO-2026-0131.`,
  'muchos-intentos': () => 'Hiciste muchas consultas seguidas. Esperá un minuto y probá de nuevo.',
  falla: () => 'No pudimos buscar tu pedido en este momento. Probá de nuevo en un rato.',
};

export default function Entrada({ codigo = '', resultado, volver = '' }: { codigo?: string; resultado?: Seguimiento; volver?: string }) {
  const falta = faltantes();
  return (
    <>
      <div className="entrada">
        <section className="entrada-seguir" aria-labelledby="seg-t">
          <h1 id="seg-t"><Camion /><span>Seguí tu pedido</span></h1>
          <p>Con el número de caso que te pasamos por WhatsApp. No hace falta tener cuenta.</p>
          <form action="/seguimiento" method="get" className="seguir-f grande" role="search">
            <label className="oculto" htmlFor="q-pub">Número de caso</label>
            <input id="q-pub" name="caso" defaultValue={codigo} placeholder="CASO-2026-0131" autoComplete="off" spellCheck={false} maxLength={60} required />
            <button className="btn btn-p">Seguir</button>
          </form>
          {resultado ? null : <img className="entrada-foto" src="/assets/equipos/cama-plana-uv-2513.webp" alt="" width={1600} height={717} />}
          {resultado ? (
            <div className="entrada-res" aria-live="polite">
              {resultado.estado === 'encontrado' ? <Recuadro html={resultado.html} /> : <div className="vacio"><p>{MENSAJE[resultado.estado](codigo)}</p></div>}
            </div>
          ) : null}
        </section>
        <section className="entrada-ingreso" aria-labelledby="ing-t">
          <h2 id="ing-t">Ingresá al portal</h2>
          <p className="ayuda">Clientes, técnicos, Coordinación y HanColor.</p>
          {falta.length ? <p className="alerta t-aviso"><span><b>Falta conectar Supabase.</b> En Vercel no están cargadas: {falta.join(', ')}. Los pasos están en el README.</span></p> : null}
          <FormIngreso volver={volver} />
        </section>
      </div>
    </>
  );
}
