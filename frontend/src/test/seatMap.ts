import {
  FlightStatus,
  SeatClass,
  SeatStatus,
  type FlightSeatMapDTO,
  type SeatDTO,
} from '@skysworn/shared';

export const FLIGHT_ID = '11111111-1111-4111-8111-111111111111';
const COLUMNS = ['A', 'B', 'C', 'D', 'E', 'F'];

/** A 20 × 6 cabin; rows 1–3 BUSINESS ×1.8, like the seed. */
export function buildSeatMap(
  overrides: Record<string, Partial<SeatDTO>> = {},
  flight: Partial<Omit<FlightSeatMapDTO, 'seats'>> = {},
): FlightSeatMapDTO {
  const seats = Array.from({ length: 120 }, (_, i): SeatDTO => {
    const rowNumber = Math.floor(i / 6) + 1;
    const columnLetter = COLUMNS[i % 6];
    const seatNumber = `${rowNumber}${columnLetter}`;
    const business = rowNumber <= 3;
    return {
      id: `22222222-2222-4222-8222-${String(i).padStart(12, '0')}`,
      flightId: FLIGHT_ID,
      seatNumber,
      rowNumber,
      columnLetter,
      seatClass: business ? SeatClass.BUSINESS : SeatClass.ECONOMY,
      priceModifier: business ? 1.8 : 1,
      status: SeatStatus.AVAILABLE,
      lockedBy: null,
      lockExpiresAt: null,
      ...overrides[seatNumber],
    };
  });
  return {
    flightId: FLIGHT_ID,
    flightNumber: 'SK013-1215',
    origin: 'BOG',
    destination: 'MDE',
    departureTime: '2026-12-16T00:45:00Z',
    basePrice: 276_000,
    status: FlightStatus.SCHEDULED,
    extraBaggageFeeCop: 120_000,
    ...flight,
    seats,
  };
}

export const LOCKED_BY_OTHER: Partial<SeatDTO> = {
  status: SeatStatus.LOCKED,
  lockedBy: 'a'.repeat(64),
  lockExpiresAt: '2099-12-13T10:05:00Z',
};
export const BOOKED: Partial<SeatDTO> = { status: SeatStatus.BOOKED };
