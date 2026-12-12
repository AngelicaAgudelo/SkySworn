import { render, screen } from '@testing-library/react';
import { Button } from './Button';
import { Input } from './Input';
import { Select } from './Select';

describe('ui/Button', () => {
  it('defaults to the primary (coral CTA) variant and themes the secondary one with tokens', () => {
    render(
      <>
        <Button>Buscar</Button>
        <Button variant="secondary">Otro</Button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Buscar' }).className).toContain('bg-sw-coral');
    expect(screen.getByRole('button', { name: 'Otro' }).className).not.toContain('bg-sw-coral');
    expect(screen.getByRole('button', { name: 'Buscar' })).toHaveAttribute('type', 'button');
  });
});

describe('ui/Input and ui/Select', () => {
  it('link the label and an accessible inline error', () => {
    render(
      <>
        <Input label="Fecha" error="Fecha inválida" />
        <Select
          label="Origen"
          error="Requerido"
          options={[{ value: 'BOG', label: 'BOG — Bogotá' }]}
        />
      </>,
    );
    const input = screen.getByLabelText('Fecha');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Fecha inválida');
    const select = screen.getByLabelText('Origen');
    expect(select).toHaveAccessibleDescription('Requerido');
    expect(screen.getByText('Requerido').className).toContain('text-sw-red');
  });

  it('does not set aria-invalid without an error', () => {
    render(<Input label="Fecha" />);
    expect(screen.getByLabelText('Fecha')).toHaveAttribute('aria-invalid', 'false');
  });
});
