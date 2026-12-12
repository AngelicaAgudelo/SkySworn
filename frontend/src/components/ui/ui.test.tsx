import { render, screen } from '@testing-library/react';
import { Button } from './Button';
import { Input } from './Input';
import { Select } from './Select';

describe('ui/Button', () => {
  it('variante primaria (CTA coral) por defecto y secundaria por token', () => {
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

describe('ui/Input y ui/Select', () => {
  it('asocian label y error inline accesible', () => {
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

  it('sin error no marca aria-invalid', () => {
    render(<Input label="Fecha" />);
    expect(screen.getByLabelText('Fecha')).toHaveAttribute('aria-invalid', 'false');
  });
});
