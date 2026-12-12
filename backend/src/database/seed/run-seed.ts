import dataSource from '../data-source';
import { todayUtc } from '../../common/validation/calendar-date';
import { seedDatabase } from './seed';

/** `npm run seed -w backend`: siembra vuelos hoy+1 … hoy+14 (UTC). Idempotente. */
async function main(): Promise<void> {
  await dataSource.initialize();
  try {
    const today = todayUtc();
    const result = await seedDatabase(dataSource, { today });
    const [{ flights, seats }] = await dataSource.query(
      `SELECT (SELECT COUNT(*) FROM flights)::int AS flights, (SELECT COUNT(*) FROM seats)::int AS seats`,
    );
    console.log(
      `Seed (${today} UTC): +${result.flightsInserted} vuelos, +${result.seatsInserted} asientos. ` +
        `Total en BD: ${flights} vuelos, ${seats} asientos.`,
    );
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error('Seed fallido:', error instanceof Error ? error.message : error);
  process.exit(1);
});
