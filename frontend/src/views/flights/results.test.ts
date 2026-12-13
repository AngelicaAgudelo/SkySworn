import type { FlightDTO, FlightSearchResponseDTO } from '@skysworn/shared';
import { applyStatusChange, findFlight, replaceFlight } from './results';

const f = (id: string, status: FlightDTO['status'] = 'SCHEDULED') => ({ id, status }) as FlightDTO;

describe('replaceFlight', () => {
  const results: FlightSearchResponseDTO = { outbound: [f('a'), f('b')], inbound: [f('c')] };

  it('replaces the flight in outbound without mutating the input', () => {
    const next = replaceFlight(results, f('b', 'DELAYED'));
    expect(next.outbound.map((x) => x.status)).toEqual(['SCHEDULED', 'DELAYED']);
    expect(next.inbound).toBe(results.inbound);
    expect(results.outbound[1].status).toBe('SCHEDULED');
  });

  it('replaces the flight in inbound', () => {
    const next = replaceFlight(results, f('c', 'CANCELLED'));
    expect(next.inbound[0].status).toBe('CANCELLED');
    expect(next.outbound).toBe(results.outbound);
  });

  it('returns the same object for an unknown flight', () => {
    expect(replaceFlight(results, f('zzz'))).toBe(results);
  });
});

describe('applyStatusChange', () => {
  const results: FlightSearchResponseDTO = { outbound: [f('a'), f('b')], inbound: [f('c')] };
  const change = (flightId: string, status: FlightDTO['status']) => ({
    flightId,
    status,
    updatedAt: '2099-12-20T10:00:00.000Z',
  });

  it('updates the status in outbound and keeps the other fields', () => {
    const full = { ...f('a'), flightNumber: 'SK1', availableSeats: 7 } as FlightDTO;
    const next = applyStatusChange({ outbound: [full], inbound: [] }, change('a', 'DELAYED'));
    expect(next.outbound[0]).toEqual({ ...full, status: 'DELAYED' });
  });

  it('updates the status in inbound and keeps outbound by reference', () => {
    const next = applyStatusChange(results, change('c', 'CANCELLED'));
    expect(next.inbound[0].status).toBe('CANCELLED');
    expect(next.outbound).toBe(results.outbound);
  });

  it('returns the same object for an unknown flight', () => {
    expect(applyStatusChange(results, change('zzz', 'CANCELLED'))).toBe(results);
  });

  it('returns the same object when the status does not change', () => {
    expect(applyStatusChange(results, change('a', 'SCHEDULED'))).toBe(results);
  });

  it('does not mutate the input', () => {
    const snapshot = structuredClone(results);
    applyStatusChange(results, change('b', 'SOLD_OUT'));
    expect(results).toEqual(snapshot);
  });
});

describe('findFlight', () => {
  const results: FlightSearchResponseDTO = { outbound: [f('a')], inbound: [f('c')] };

  it('finds a flight in either list', () => {
    expect(findFlight(results, 'a')).toBe(results.outbound[0]);
    expect(findFlight(results, 'c')).toBe(results.inbound[0]);
  });

  it('returns undefined for an unknown id', () => {
    expect(findFlight(results, 'zzz')).toBeUndefined();
  });
});
