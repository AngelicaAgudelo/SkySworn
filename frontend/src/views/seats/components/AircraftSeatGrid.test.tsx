import { render, screen, within } from '@testing-library/react';
import { BOOKED, buildSeatMap, LOCKED_BY_OTHER } from '../../../test/seatMap';
import { AircraftSeatGrid } from './AircraftSeatGrid';

function renderGrid(overrides = {}) {
  const map = buildSeatMap(overrides);
  render(<AircraftSeatGrid seats={map.seats} />);
  return map;
}

const seatButton = (seatNumber: string) =>
  screen.getByRole('button', { name: new RegExp(`^Asiento ${seatNumber},`) });

describe('AircraftSeatGrid', () => {
  it('renders the 20 numbered rows with 6 seats each', () => {
    renderGrid();
    const rows = screen.getAllByRole('group', { name: /^Fila \d+$/ });
    expect(rows).toHaveLength(20);
    expect(within(rows[0]).getAllByRole('button')).toHaveLength(6);
    expect(within(rows[19]).getByText('20')).toBeInTheDocument();
  });

  it('separates A B C from D E F with an aisle on every row and in the header', () => {
    renderGrid();
    const header = screen.getByTestId('seat-columns');
    expect(
      Array.from(header.children).map(
        (cell) => cell.getAttribute('data-column') ?? cell.textContent,
      ),
    ).toEqual(['', 'A', 'B', 'C', 'aisle', 'D', 'E', 'F']);

    const row = screen.getByRole('group', { name: 'Fila 7' });
    const cells = Array.from(row.children).map(
      (cell) => cell.getAttribute('data-column') ?? cell.textContent,
    );
    expect(cells).toEqual(['7', 'A', 'B', 'C', 'aisle', 'D', 'E', 'F']);
  });

  it('labels the Business rows with their surcharge and the Economy rows apart', () => {
    renderGrid();
    expect(screen.getByRole('heading', { name: 'Business · recargo 80 %' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Economy' })).toBeInTheDocument();
    expect(seatButton('3F')).toHaveAccessibleName('Asiento 3F, Business, disponible');
    expect(seatButton('4A')).toHaveAccessibleName('Asiento 4A, Economy, disponible');
  });

  it('disables BOOKED seats', () => {
    renderGrid({ '5C': BOOKED });
    expect(seatButton('5C')).toBeDisabled();
    expect(seatButton('5C')).toHaveAccessibleName('Asiento 5C, Economy, ocupado');
    expect(seatButton('5D')).toBeEnabled();
  });

  it('shows the lock on a seat LOCKED by another session and disables it', () => {
    renderGrid({ '2B': LOCKED_BY_OTHER });
    const seat = seatButton('2B');
    expect(seat).toBeDisabled();
    expect(seat).toHaveAccessibleName('Asiento 2B, Business, bloqueado por otro pasajero');
    expect(seat).toHaveAttribute('data-appearance', 'other');
    expect(within(seat).getByTestId('icon-lock')).toBeInTheDocument();
    expect(within(seatButton('2C')).queryByTestId('icon-lock')).not.toBeInTheDocument();
  });

  it('sets aria-pressed only on interactive seats and distinguishes available hover from blocked peach', () => {
    const myHash = 'b'.repeat(64);
    const map = buildSeatMap({
      '1B': { status: 'LOCKED', lockedBy: myHash, lockExpiresAt: '2099-01-01T00:00:00.000Z' },
      '2B': LOCKED_BY_OTHER,
      '5C': BOOKED,
    });
    render(<AircraftSeatGrid seats={map.seats} myLockHash={myHash} />);

    const available = seatButton('1A');
    const mine = seatButton('1B');
    const other = seatButton('2B');
    const booked = seatButton('5C');

    expect(available).toHaveAttribute('aria-pressed', 'false');
    expect(mine).toHaveAttribute('aria-pressed', 'true');
    expect(other).not.toHaveAttribute('aria-pressed');
    expect(booked).not.toHaveAttribute('aria-pressed');

    expect(available).toHaveClass(
      'hover:border-sw-coral',
      'hover:bg-sw-peach-soft',
      'hover:-translate-y-px',
    );
    expect(available).not.toHaveClass('hover:bg-sw-peach');
    expect(other).toHaveClass('bg-sw-peach');
  });
});
