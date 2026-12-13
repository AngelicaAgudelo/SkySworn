import { act, render, screen } from '@testing-library/react';
import { recordServerDate, resetServerClock } from '../../../services/serverClock';
import { LockCountdown } from './LockCountdown';

const NOW = Date.parse('2026-12-13T12:00:00.000Z');
const at = (ms: number) => new Date(NOW + ms).toISOString();

const timer = () => screen.getByRole('timer');
const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('LockCountdown', () => {
  beforeEach(() => {
    resetServerClock();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    resetServerClock();
  });

  it('shows the time left as MM:SS next to its label', () => {
    render(<LockCountdown expiresAt={at(299_400)} />);

    expect(timer()).toHaveTextContent('04:59');
    expect(screen.getByTestId('lock-countdown')).toHaveTextContent('Tiempo restante 04:59');
  });

  it('counts down every second', () => {
    render(<LockCountdown expiresAt={at(125_000)} />);
    expect(timer()).toHaveTextContent('02:05');

    tick(1000);
    expect(timer()).toHaveTextContent('02:04');
    tick(65_000);
    expect(timer()).toHaveTextContent('00:59');
  });

  it('turns red only under one minute', () => {
    render(<LockCountdown expiresAt={at(60_500)} />);
    expect(timer()).toHaveTextContent('01:00');
    expect(screen.getByTestId('lock-countdown')).not.toHaveAttribute('data-urgent');
    expect(timer()).not.toHaveClass('text-sw-red');

    tick(600);

    expect(timer()).toHaveTextContent('00:59');
    expect(screen.getByTestId('lock-countdown')).toHaveAttribute('data-urgent', 'true');
    expect(timer()).toHaveClass('text-sw-red');
  });

  it('stops at 00:00 and never shows a negative time', () => {
    render(<LockCountdown expiresAt={at(1500)} />);

    tick(1600);
    expect(timer()).toHaveTextContent('00:00');
    tick(10_000);
    expect(timer()).toHaveTextContent('00:00');
  });

  it('an expiry already in the past shows 00:00', () => {
    render(<LockCountdown expiresAt={at(-5000)} />);
    expect(timer()).toHaveTextContent('00:00');
  });

  it('follows a new expiry when the nearest lock changes', () => {
    const { rerender } = render(<LockCountdown expiresAt={at(30_500)} />);
    expect(timer()).toHaveTextContent('00:30');

    rerender(<LockCountdown expiresAt={at(200_500)} />);

    expect(timer()).toHaveTextContent('03:20');
  });

  it.each([
    ['behind', 120_000],
    ['ahead', -120_000],
  ])('a local clock 2 minutes %s does not change the time left', (_label, offset) => {
    recordServerDate(new Date(NOW + offset).toUTCString(), NOW, NOW);

    render(<LockCountdown expiresAt={new Date(NOW + offset + 90_000).toISOString()} />);

    expect(timer().textContent).toMatch(/^01:(29|30)$/);
  });
});
