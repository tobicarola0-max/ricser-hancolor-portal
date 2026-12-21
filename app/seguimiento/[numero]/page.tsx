import type { Metadata } from 'next';
import Entrada from '@/componentes/Entrada';
import Publico from '@/componentes/Publico';
import { faltantes } from '@/servidor/config';
import { seguir } from '@/servidor/seguimiento';

export const metadata: Metadata = { title: 'Seguimiento' };
export const dynamic = 'force-dynamic';

export default async function Pagina({ params }: { params: Promise<{ numero: string }> }) {
  const codigo = decodeURIComponent((await params).numero).trim().slice(0, 60);
  return <Publico><Entrada codigo={codigo} resultado={faltantes().length ? { estado: 'falla' } : await seguir(codigo)} /></Publico>;
}
