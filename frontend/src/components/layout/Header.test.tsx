import { render, screen } from '@testing-library/react';
import { Header } from './Header';

describe('Header', () => {
  it('renderiza el logo oficial con alt "SkySworn" desde el kit de marca', () => {
    render(<Header />);
    const logo = screen.getByRole('img', { name: 'SkySworn' });
    expect(logo).toHaveAttribute('src', expect.stringContaining('logo-horizontal'));
  });

  it('muestra el lema de marca', () => {
    render(<Header />);
    expect(screen.getByText('Every journey, a promise.')).toBeInTheDocument();
  });

  it('es el banner de la página', () => {
    render(<Header />);
    expect(screen.getByRole('banner')).toBeInTheDocument();
  });
});
