import { Link } from 'react-router-dom';

export function NotFoundView() {
  return (
    <section className="flex flex-col items-start gap-4 rounded-sw-md bg-sw-white p-6 shadow-sw-card">
      <h1 className="text-2xl font-bold text-sw-red sm:text-3xl">Página no encontrada</h1>
      <Link
        to="/"
        className="rounded-sw-sm font-heading font-semibold text-sw-charcoal underline decoration-sw-coral decoration-2 underline-offset-4 hover:decoration-sw-red"
      >
        Volver a la búsqueda
      </Link>
    </section>
  );
}
