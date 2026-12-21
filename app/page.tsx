import Entrada from '@/componentes/Entrada';
import Publico from '@/componentes/Publico';

export const dynamic = 'force-dynamic';

export default async function Inicio({ searchParams }: { searchParams: Promise<{ volver?: string }> }) {
  const { volver } = await searchParams;
  return <Publico><Entrada volver={typeof volver === 'string' ? volver : ''} /></Publico>;
}
