import { ROUTE_THROTTLES } from './route-throttle';

describe('ROUTE_THROTTLES', () => {
  it('reads the booking limit from its own variables, not from another route (HU3 Q12)', () => {
    expect(ROUTE_THROTTLES.booking).toEqual({
      limit: 'BOOKING_THROTTLE_LIMIT',
      ttl: 'BOOKING_THROTTLE_TTL_MS',
    });
  });
});
