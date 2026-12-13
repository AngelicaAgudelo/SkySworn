import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Header } from './Header';

function renderHeader() {
  return render(
    <MemoryRouter>
      <Header />
    </MemoryRouter>,
  );
}

describe('Header', () => {
  it('renders the official brand kit logo with alt "SkySworn"', () => {
    renderHeader();
    const logo = screen.getByRole('img', { name: 'SkySworn' });
    expect(logo).toHaveAttribute('src', expect.stringContaining('logo-horizontal'));
  });

  it('links the logo to the search route', () => {
    renderHeader();
    expect(screen.getByRole('link', { name: 'SkySworn' })).toHaveAttribute('href', '/');
  });

  it('shows the brand tagline', () => {
    renderHeader();
    expect(screen.getByText('Every journey, a promise.')).toBeInTheDocument();
  });

  it('is the page banner', () => {
    renderHeader();
    expect(screen.getByRole('banner')).toBeInTheDocument();
  });
});
