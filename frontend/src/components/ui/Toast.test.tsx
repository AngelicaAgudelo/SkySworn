import { act, render, screen } from '@testing-library/react';
import { Toast } from './Toast';

describe('ui/Toast', () => {
  afterEach(() => vi.useRealTimers());

  it('announces the message in a polite live region that exists before the message', () => {
    const { rerender } = render(<Toast toast={null} onDismiss={() => undefined} />);
    const region = screen.getByTestId('toast-region');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toBeEmptyDOMElement();

    rerender(<Toast toast={{ id: 1, message: 'Hola' }} onDismiss={() => undefined} />);
    expect(region).toHaveTextContent('Hola');
  });

  it('dismisses itself after a few seconds, counting again for a new toast', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const { rerender } = render(<Toast toast={{ id: 1, message: 'Uno' }} onDismiss={onDismiss} />);
    act(() => vi.advanceTimersByTime(3000));
    rerender(<Toast toast={{ id: 2, message: 'Uno' }} onDismiss={onDismiss} />);
    act(() => vi.advanceTimersByTime(3000));
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
