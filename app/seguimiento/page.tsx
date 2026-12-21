/* El formulario manda ?caso=…: se pasa a una dirección limpia, que se puede compartir */
import { redirect } from 'next/navigation';

export default async function Buscar({ searchParams }: { searchParams: Promise<{ caso?: string }> }) {
  const { caso } = await searchParams, codigo = String(caso ?? '').trim().slice(0, 60);
  redirect(codigo ? `/seguimiento/${encodeURIComponent(codigo)}` : '/');
}
