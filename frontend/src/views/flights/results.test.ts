import type { FlightDTO, FlightSearchResponseDTO } from '@skysworn/shared';
import { replaceFlight } from './results';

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
