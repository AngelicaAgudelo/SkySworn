import { Flight } from '../flights/flight.entity';
import { Seat } from '../seats/seat.entity';

/** For DataSources created outside Nest (migration CLI, seed, tests). */
export const ENTITIES = [Flight, Seat];
