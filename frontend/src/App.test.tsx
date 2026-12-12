import { render, screen } from '@testing-library/react';
import App from './App';
import * as healthService from './services/health.service';
import { ApiError } from './services/api.client';

describe('App', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the brand header and the backend OK status', async () => {
    vi.spyOn(healthService, 'getHealth').mockResolvedValue({
      status: 'ok',
      postgres: 'up',
      redis: 'up',
    });
    render(<App />);
    expect(screen.getByRole('img', { name: 'SkySworn' })).toBeInTheDocument();
    expect(await screen.findByText('Servicio disponible')).toBeInTheDocument();
  });

  it('shows the flight search view', async () => {
    vi.spyOn(healthService, 'getHealth').mockResolvedValue({
      status: 'ok',
      postgres: 'up',
      redis: 'up',
    });
    render(<App />);
    expect(screen.getByRole('button', { name: 'Buscar vuelos' })).toBeInTheDocument();
    expect(await screen.findByText('Servicio disponible')).toBeInTheDocument();
  });

  it('reports when the backend is unavailable', async () => {
    vi.spyOn(healthService, 'getHealth').mockRejectedValue(
      new ApiError(0, 'No se pudo conectar con el servidor', []),
    );
    render(<App />);
    expect(await screen.findByText('Servicio no disponible')).toBeInTheDocument();
  });
});
