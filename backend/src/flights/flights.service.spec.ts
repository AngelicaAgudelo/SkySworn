import { FlightStatus, TripType } from '@skysworn/shared';
import type { SeatLockPort } from '../seats/ports/seat-lock.port';
import type { FlightsRepository, FlightWithSeatCounts } from './flights.repository';
import { FlightsService } from './flights.service';
import { toFlightDTO } from './flights.mapper';

function row(overrides: Partial<FlightWithSeatCounts> = {}): FlightWithSeatCounts {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    flightNumber: 'SK101-1220',
    origin: 'BOG',
    destination: 'MDE',
    departureTime: new Date('2026-12-20T06:00:00Z'),
    arrivalTime: new Date('2026-12-20T06:55:00Z'),
    basePrice: 250000,
    status: FlightStatus.SCHEDULED,
    totalSeats: 120,
    bookedSeats: 3,
    ...overrides,
  };
}

describe('toFlightDTO', () => {
  it('expone exactamente los 9 campos públicos con fechas ISO', () => {
    const dto = toFlightDTO(row(), 2);
    expect(Object.keys(dto).sort()).toEqual(
      [
        'arrivalTime',
        'availableSeats',
        'basePrice',
        'departureTime',
        'destination',
        'flightNumber',
        'id',
        'origin',
        'status',
      ].sort(),
    );
    expect(dto).toMatchObject({
      departureTime: '2026-12-20T06:00:00.000Z',
      arrivalTime: '2026-12-20T06:55:00.000Z',
      basePrice: 250000,
      availableSeats: 115,
    });
  });

  it('availableSeats nunca es negativo', () => {
    expect(toFlightDTO(row({ totalSeats: 2, bookedSeats: 1 }), 5).availableSeats).toBe(0);
  });
});

describe('FlightsService.search', () => {
  const repository = { findByRouteAndDay: jest.fn() };
  const seatLocks: jest.Mocked<SeatLockPort> = { countActiveLocks: jest.fn() };
  const service = new FlightsService(repository as unknown as FlightsRepository, seatLocks);

  beforeEach(() => jest.resetAllMocks());

  it('ONE_WAY: consulta la ruta del día, descuenta bloqueos y devuelve inbound vacío', async () => {
    const a = row();
    const b = row({ id: '22222222-2222-4222-8222-222222222222', bookedSeats: 0 });
    repository.findByRouteAndDay.mockResolvedValue([a, b]);
    seatLocks.countActiveLocks.mockResolvedValue(new Map([[a.id, 2]]));

    const result = await service.search({
      tripType: TripType.ONE_WAY,
      origin: 'BOG',
      destination: 'MDE',
      departureDate: '2026-12-20',
    });

    expect(repository.findByRouteAndDay).toHaveBeenCalledWith('BOG', 'MDE', '2026-12-20');
    expect(seatLocks.countActiveLocks).toHaveBeenCalledTimes(1);
    expect(seatLocks.countActiveLocks).toHaveBeenCalledWith([a.id, b.id]);
    expect(result.outbound.map((f) => f.availableSeats)).toEqual([115, 120]);
    expect(result.inbound).toEqual([]);
  });

  it('sin resultados no consulta Redis', async () => {
    repository.findByRouteAndDay.mockResolvedValue([]);
    const result = await service.search({
      tripType: TripType.ONE_WAY,
      origin: 'BOG',
      destination: 'MDE',
      departureDate: '2026-12-20',
    });
    expect(result).toEqual({ outbound: [], inbound: [] });
    expect(seatLocks.countActiveLocks).not.toHaveBeenCalled();
  });
});
