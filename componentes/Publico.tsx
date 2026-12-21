/* Marco de las páginas abiertas: logo arriba y los equipos HanColor al pie. */
import Link from 'next/link';
import { Catalogo } from '@/portal/catalogo.js';

type Modelo = { id: string; nombre: string; thumb: string };

export default function Publico({ children }: { children: React.ReactNode }) {
  return (
    <div className="publico">
      <a className="saltar" href="#vista">Ir al contenido</a>
      <header className="top">
        <Link className="marca" href="/" aria-label="Ricser, portal de servicio técnico"><img src="/assets/marca/ricser-logo-blanco.webp" alt="Ricser" width={720} height={181} /><span>Servicio técnico</span></Link>
      </header>
      <main id="vista" tabIndex={-1}>{children}</main>
      <footer className="pie">
        <div className="flota" aria-label="Equipos HanColor"><div className="flota-pista">
          {[0, 1].map(vuelta => <ul key={vuelta} aria-hidden={vuelta ? true : undefined}>{(Catalogo.lista as Modelo[]).map(m => <li key={m.id}><img src={m.thumb} alt="" loading="lazy" /><span>{m.nombre}</span></li>)}</ul>)}
        </div></div>
        <div className="pie-fila"><img src="/assets/marca/ricser-logo-blanco.webp" alt="Ricser Printers & Plotters" width={720} height={181} /><p>Importadores directos y exclusivos de HanColor.</p></div>
      </footer>
    </div>
  );
}
