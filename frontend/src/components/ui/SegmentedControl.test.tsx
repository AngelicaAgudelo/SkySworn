import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SegmentedControl } from './SegmentedControl';

const OPTIONS = [
  { value: 'ONE_WAY', label: 'Solo ida' },
  { value: 'ROUND_TRIP', label: 'Ida y vuelta' },
] as const;

function Harness({ onChange = vi.fn() }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState<string>('ONE_WAY');
  return (
    <SegmentedControl
      label="Tipo de viaje"
      options={OPTIONS}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('ui/SegmentedControl', () => {
  it('renders an accessible radiogroup with one checked radio', () => {
    render(<Harness />);
    expect(screen.getByRole('radiogroup', { name: 'Tipo de viaje' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Solo ida' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Ida y vuelta' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('uses a roving tabindex: only the checked radio is tabbable', () => {
    render(<Harness />);
    expect(screen.getByRole('radio', { name: 'Solo ida' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('radio', { name: 'Ida y vuelta' })).toHaveAttribute('tabindex', '-1');
  });

  it('selects an option on click', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Ida y vuelta' }));
    expect(onChange).toHaveBeenCalledWith('ROUND_TRIP');
    expect(screen.getByRole('radio', { name: 'Ida y vuelta' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('moves selection and focus with the arrow keys, wrapping around', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.tab();
    expect(screen.getByRole('radio', { name: 'Solo ida' })).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    const roundTrip = screen.getByRole('radio', { name: 'Ida y vuelta' });
    expect(roundTrip).toHaveFocus();
    expect(roundTrip).toHaveAttribute('aria-checked', 'true');

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Solo ida' })).toHaveFocus();

    await user.keyboard('{ArrowLeft}');
    expect(roundTrip).toHaveFocus();
  });
});
