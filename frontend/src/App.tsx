import { useEffect, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { MainLayout } from './components/layout/MainLayout';
import { getHealth } from './services/health.service';
import { BookingConfirmationView } from './views/booking/BookingConfirmationView';
import { CheckoutView } from './views/checkout/CheckoutView';
import { FlightDashboardView } from './views/dashboard/FlightDashboardView';
import { FlightsView } from './views/flights/FlightsView';
import { NotFoundView } from './views/not-found/NotFoundView';
import { SeatMapView } from './views/seats/SeatMapView';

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
      <Routes>
        <Route path="/" element={<FlightsView />} />
        <Route path="/flights/:flightId/seats" element={<SeatMapView />} />
        <Route path="/flights/:flightId/checkout" element={<CheckoutView />} />
        <Route path="/flights/:flightId/dashboard" element={<FlightDashboardView />} />
        <Route path="/bookings/:pnrCode" element={<BookingConfirmationView />} />
        <Route path="*" element={<NotFoundView />} />
      </Routes>
      <p className="mt-8 inline-flex items-center gap-2 text-xs text-sw-muted">
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${DOT[apiState]}`} />
        {LABELS[apiState]}
      </p>
    </MainLayout>
  );
}
