import { useEffect, useState } from 'react';
import { MainLayout } from './components/layout/MainLayout';
import { getHealth } from './services/health.service';

type ApiState = 'checking' | 'up' | 'down';

const LABELS: Record<ApiState, string> = {
  checking: 'Verificando servicio…',
  up: 'Servicio disponible',
  down: 'Servicio no disponible',
};

const DOT: Record<ApiState, string> = {
  checking: 'bg-sw-peach',
  up: 'bg-sw-orange',
  down: 'bg-sw-red',
};

export default function App() {
  const [apiState, setApiState] = useState<ApiState>('checking');

  useEffect(() => {
    const controller = new AbortController();
    getHealth(controller.signal)
      .then((health) => setApiState(health.status === 'ok' ? 'up' : 'down'))
      .catch(() => {
        if (!controller.signal.aborted) setApiState('down');
      });
    return () => controller.abort();
  }, []);

  return (
    <MainLayout>
      <section className="rounded-sw-lg bg-sw-white p-6 shadow-sw-card">
        <h1 className="text-2xl font-bold text-sw-red">Tu próximo destino, más cerca.</h1>
        <p className="mt-2 text-sw-muted">
          La búsqueda de vuelos estará disponible en la siguiente etapa.
        </p>
        <p className="mt-4 inline-flex items-center gap-2 text-sm" role="status">
          <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${DOT[apiState]}`} />
          {LABELS[apiState]}
        </p>
      </section>
    </MainLayout>
  );
}
