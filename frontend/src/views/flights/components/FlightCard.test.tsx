import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import type { FlightDTO } from '@skysworn/shared';
import { FlightCard } from './FlightCard';

const renderCard = (card: ReactElement) => render(<MemoryRouter>{card}</MemoryRouter>);

const flight: FlightDTO = {
  id: '11111111-1111-4111-8111-111111111111',
  flightNumber: 'SK101-1220',
  origin: 'BOG',
  destination: 'MDE',
  departureTime: '2026-12-20T11:00:00Z',
  arrivalTime: '2026-12-20T11:55:00Z',
  basePrice: 250000,
  status: 'SCHEDULED',
  availableSeats: 115,
};

describe('FlightCard', () => {
  it('shows times, duration, flight number, route, seats and price', () => {
    renderCard(<FlightCard flight={flight} />);
    const card = screen.getByRole('article', { name: 'Vuelo SK101-1220' });
    const q = within(card);
    expect(q.getByText('06:00')).toBeInTheDocument();
    expect(q.getByText('06:55')).toBeInTheDocument();
    expect(q.getByText('55 min')).toBeInTheDocument();
    expect(q.getByText('SK101-1220')).toBeInTheDocument();
    expect(q.getByText('BOG')).toBeInTheDocument();
    expect(q.getByText('MDE')).toBeInTheDocument();
    expect(q.getByText('115 cupos disponibles')).toBeInTheDocument();
    expect(q.getByText(/hora local/i)).toBeInTheDocument();
    expect(q.getByTestId('flight-price').textContent?.replace(/\s/g, ' ')).toBe('$ 250.000');
    expect(q.getByRole('button', { name: 'Seleccionar' })).toBeEnabled();
  });

  it('shows no luggage label or icon: the flight model has no luggage data', () => {
    renderCard(<FlightCard flight={flight} />);
    const card = screen.getByRole('article', { name: 'Vuelo SK101-1220' });
    expect(within(card).queryByText(/equipaje/i)).not.toBeInTheDocument();
    expect(within(card).queryByTestId('icon-luggage')).not.toBeInTheDocument();
  });

  it('marks +1 when arrival falls on the next local day', () => {
    renderCard(
      <FlightCard
        flight={{
          ...flight,
          departureTime: '2026-12-21T04:00:00Z',
          arrivalTime: '2026-12-21T05:30:00Z',
        }}
      />,
    );
    expect(screen.getByText('+1')).toBeInTheDocument();
  });

  it('"Seleccionar" reports the chosen flight', async () => {
    const onSelect = vi.fn();
    renderCard(<FlightCard flight={flight} onSelect={onSelect} />);
    await userEvent.click(screen.getByRole('button', { name: 'Seleccionar' }));
    expect(onSelect).toHaveBeenCalledWith(flight);
  });

  it('shows the "A tiempo" badge for a scheduled flight', () => {
    renderCard(<FlightCard flight={flight} />);
    expect(screen.getByText('A tiempo')).toBeInTheDocument();
  });

  it('DELAYED keeps selection enabled and shows "Retrasado"', () => {
    renderCard(<FlightCard flight={{ ...flight, status: 'DELAYED' }} />);
    expect(screen.getByText('Retrasado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Seleccionar' })).toBeEnabled();
  });

  it.each([
    ['CANCELLED', 115, 'Cancelado', 'Vuelo cancelado'],
    ['SOLD_OUT', 115, 'Agotado', 'Sin cupos'],
    ['SCHEDULED', 0, 'Agotado', 'Sin cupos'],
    ['DELAYED', 0, 'Agotado', 'Sin cupos'],
  ] as const)(
    '%s with %i seats → badge "%s" and a disabled "%s" button',
    async (status, availableSeats, badge, reason) => {
      const onSelect = vi.fn();
      renderCard(<FlightCard flight={{ ...flight, status, availableSeats }} onSelect={onSelect} />);
      expect(screen.getByText(badge)).toBeInTheDocument();
      expect(screen.queryByText(/cupos? disponibles?/)).not.toBeInTheDocument();
      const button = screen.getByRole('button', { name: reason });
      expect(button).toBeDisabled();
      await userEvent.click(button);
      expect(onSelect).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['SCHEDULED', 115],
    ['DELAYED', 115],
    ['SOLD_OUT', 115],
    ['SCHEDULED', 0],
    ['CANCELLED', 115],
  ] as const)('%s with %i seats links to its occupancy dashboard', (status, availableSeats) => {
    renderCard(<FlightCard flight={{ ...flight, status, availableSeats }} />);
    const card = screen.getByRole('article', { name: 'Vuelo SK101-1220' });
    expect(within(card).getByRole('link', { name: 'Ver ocupación' })).toHaveAttribute(
      'href',
      `/flights/${flight.id}/dashboard`,
    );
  });
});
