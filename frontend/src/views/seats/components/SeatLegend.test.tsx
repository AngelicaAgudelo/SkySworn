import { render, screen, within } from '@testing-library/react';
import { SeatLegend } from './SeatLegend';

describe('SeatLegend', () => {
  it('lists the 4 seat states', () => {
    render(<SeatLegend />);
    const legend = screen.getByRole('list', { name: 'Leyenda de asientos' });
    const items = within(legend).getAllByRole('listitem');
    const labels = ['Disponible', 'Seleccionado por ti', 'Bloqueado por otro pasajero', 'Ocupado'];
    expect(items).toHaveLength(4);
    labels.forEach((label, i) => expect(within(items[i]).getByText(label)).toBeInTheDocument());
  });

  it('shows the lock icon on the "blocked by another passenger" sample', () => {
    render(<SeatLegend />);
    const item = screen.getByText('Bloqueado por otro pasajero').closest('li')!;
    expect(within(item).getByTestId('seat-swatch')).toHaveAttribute('data-appearance', 'other');
    expect(within(item).getByTestId('icon-lock')).toBeInTheDocument();
  });
});
