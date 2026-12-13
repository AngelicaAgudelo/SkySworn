import { CreateFlights1797033600000 } from './1797033600000-CreateFlights';
import { CreateSeats1797033600001 } from './1797033600001-CreateSeats';
import { CreateBookings1797033600002 } from './1797033600002-CreateBookings';

/** Explicit list (no globs) so ts-node, Jest and dist/ load the same migrations. */
export const MIGRATIONS = [
  CreateFlights1797033600000,
  CreateSeats1797033600001,
  CreateBookings1797033600002,
];
