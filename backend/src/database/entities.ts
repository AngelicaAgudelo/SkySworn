import { Flight } from '../flights/flight.entity';
import { Seat } from '../seats/seat.entity';

/** Entidades para DataSources fuera de Nest (CLI de migraciones, seed, pruebas). */
export const ENTITIES = [Flight, Seat];
