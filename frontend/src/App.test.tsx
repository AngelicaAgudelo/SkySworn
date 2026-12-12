import { render, screen } from '@testing-library/react';
import App from './App';
import * as healthService from './services/health.service';
import { ApiError } from './services/api.client';

describe('App', () => {
  afterEach(() => vi.restoreAllMocks());

  it('muestra el header de marca y el estado OK del backend', async () => {
    vi.spyOn(healthService, 'getHealth').mockResolvedValue({
      status: 'ok',
      postgres: 'up',
      redis: 'up',
    });
    render(<App />);
    expect(screen.getByRole('img', { name: 'SkySworn' })).toBeInTheDocument();
    expect(await screen.findByText('Servicio disponible')).toBeInTheDocument();
  });

  it('muestra la vista de búsqueda de vuelos', async () => {
    vi.spyOn(healthService, 'getHealth').mockResolvedValue({
      status: 'ok',
      postgres: 'up',
      redis: 'up',
    });
    render(<App />);
    expect(screen.getByRole('button', { name: 'Buscar vuelos' })).toBeInTheDocument();
    expect(await screen.findByText('Servicio disponible')).toBeInTheDocument();
  });

  it('informa cuando el backend no está disponible', async () => {
    vi.spyOn(healthService, 'getHealth').mockRejectedValue(
      new ApiError(0, 'No se pudo conectar con el servidor', []),
    );
    render(<App />);
    expect(await screen.findByText('Servicio no disponible')).toBeInTheDocument();
  });
});
