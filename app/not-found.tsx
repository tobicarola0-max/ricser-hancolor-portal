import Link from 'next/link';
import Publico from '@/componentes/Publico';

export default function NoExiste() {
  return <Publico><section className="entrada-ingreso solo-una"><h1>Esa página no existe</h1><p className="ayuda">Puede que el enlace esté mal escrito o sea de una versión anterior.</p><Link className="btn btn-p" href="/">Ir al inicio</Link></section></Publico>;
}
