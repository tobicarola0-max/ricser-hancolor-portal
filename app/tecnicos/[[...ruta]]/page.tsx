import type { Metadata } from 'next';
import Portal from '@/componentes/Portal';
import { datosDe } from '@/servidor/datos';
import { exigirRol } from '@/servidor/sesion';

export const metadata: Metadata = { title: 'Técnicos' };
export const dynamic = 'force-dynamic';

export default async function Pagina() {
  const sesion = await exigirRol('tecnico');
  return <Portal sesion={sesion} entrega={await datosDe(sesion)} />;
}
