import dataSource from '../data-source';
import { todayUtc } from '../../common/validation/calendar-date';
import { seedDatabase } from './seed';

async function main(): Promise<void> {
  await dataSource.initialize();
  try {
    const today = todayUtc();
    const result = await seedDatabase(dataSource, { today });
    const [{ flights, seats }] = await dataSource.query(
      `SELECT (SELECT COUNT(*) FROM flights)::int AS flights, (SELECT COUNT(*) FROM seats)::int AS seats`,
    );
    console.log(
      `Seed (${today} UTC): +${result.flightsInserted} flights, +${result.seatsInserted} seats, ${result.seatsBooked} seats booked. ` +
        `Database total: ${flights} flights, ${seats} seats.`,
    );
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error('Seed failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
