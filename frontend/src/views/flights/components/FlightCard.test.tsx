import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FlightDTO } from '@skysworn/shared';
import { FlightCard } from './FlightCard';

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
  it('muestra horarios, duración, número de vuelo, ruta, cupos y precio', () => {
    render(<FlightCard flight={flight} />);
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

  it('indica +1 cuando la llegada es al día siguiente (hora local)', () => {
    render(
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

  it('"Seleccionar" notifica el vuelo elegido', async () => {
    const onSelect = vi.fn();
    render(<FlightCard flight={flight} onSelect={onSelect} />);
    await userEvent.click(screen.getByRole('button', { name: 'Seleccionar' }));
    expect(onSelect).toHaveBeenCalledWith(flight);
  });
});
