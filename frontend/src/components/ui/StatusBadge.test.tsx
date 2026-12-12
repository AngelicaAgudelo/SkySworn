import { render, screen } from '@testing-library/react';
import type { FlightStatus } from '@skysworn/shared';
import { StatusBadge } from './StatusBadge';

describe('ui/StatusBadge', () => {
  it.each<[FlightStatus, string, string]>([
    ['SCHEDULED', 'A tiempo', 'text-sw-charcoal'],
    ['DELAYED', 'Retrasado', 'bg-sw-peach'],
    ['CANCELLED', 'Cancelado', 'bg-sw-red'],
    ['SOLD_OUT', 'Agotado', 'text-sw-red'],
  ])('%s → "%s" themed with tokens', (status, label, token) => {
    render(<StatusBadge status={status} />);
    const badge = screen.getByText(label);
    expect(badge.className).toContain(token);
    expect(badge.className).not.toMatch(/#|\[/);
  });
});
