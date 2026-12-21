import type { Metadata, Viewport } from 'next';
import { Archivo, JetBrains_Mono, Space_Grotesk } from 'next/font/google';
import './portal.css';

/* Las letras se sirven desde el propio portal: no hay pedidos a Google */
const titulos = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--letra-titulos', display: 'swap' });
const texto = Space_Grotesk({ subsets: ['latin'], variable: '--letra-texto', display: 'swap' });
const numeros = JetBrains_Mono({ subsets: ['latin'], variable: '--letra-numeros', display: 'swap' });

export const metadata: Metadata = { title: { default: 'Portal de Servicio Técnico · Ricser', template: '%s · Ricser' }, description: 'Seguimiento de pedidos y servicio técnico de Ricser.', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: '#000f16', viewportFit: 'cover' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="es-AR" className={`${titulos.variable} ${texto.variable} ${numeros.variable}`}><body>{children}</body></html>;
}
