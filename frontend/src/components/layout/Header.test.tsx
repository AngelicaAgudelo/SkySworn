import { render, screen } from '@testing-library/react';
import { Header } from './Header';

describe('Header', () => {
  it('renders the official brand kit logo with alt "SkySworn"', () => {
    render(<Header />);
    const logo = screen.getByRole('img', { name: 'SkySworn' });
    expect(logo).toHaveAttribute('src', expect.stringContaining('logo-horizontal'));
  });

  it('shows the brand tagline', () => {
    render(<Header />);
    expect(screen.getByText('Every journey, a promise.')).toBeInTheDocument();
  });

  it('is the page banner', () => {
    render(<Header />);
    expect(screen.getByRole('banner')).toBeInTheDocument();
  });
});
