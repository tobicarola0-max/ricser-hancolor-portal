import type { Metadata } from 'next';
import Portal from '@/componentes/Portal';
import { datosDe } from '@/servidor/datos';
import { exigirRol } from '@/servidor/sesion';

export const metadata: Metadata = { title: 'Administrador General' };
export const dynamic = 'force-dynamic';

export default async function Pagina() {
  const sesion = await exigirRol('admin_general');
  return <Portal sesion={sesion} entrega={await datosDe(sesion)} />;
}
