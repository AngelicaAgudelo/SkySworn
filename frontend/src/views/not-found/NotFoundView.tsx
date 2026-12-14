import { Link } from 'react-router-dom';
import { TEXT_LINK_CLASS } from '../../components/ui/buttonStyles';

export function NotFoundView() {
  return (
    <section className="flex flex-col items-start gap-4 rounded-sw-md bg-sw-white p-6 shadow-sw-card">
      <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">Página no encontrada</h1>
      <Link to="/" className={TEXT_LINK_CLASS}>
        Volver a la búsqueda
      </Link>
    </section>
  );
}
