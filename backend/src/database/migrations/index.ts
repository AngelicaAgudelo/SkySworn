import { CreateFlights1797033600000 } from './1797033600000-CreateFlights';
import { CreateSeats1797033600001 } from './1797033600001-CreateSeats';

/** Lista explícita (sin globs): funciona igual con ts-node, Jest y el build en dist/. */
export const MIGRATIONS = [CreateFlights1797033600000, CreateSeats1797033600001];
