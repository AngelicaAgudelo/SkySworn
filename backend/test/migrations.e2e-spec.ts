import { DataSource } from 'typeorm';
import { buildTypeOrmOptions } from '../src/common/database/typeorm.options';

/** T1.1/T1.2: el esquema creado por migraciones protege la integridad aunque falle la app. */
describe('Migraciones flights/seats (integración)', () => {
  let db: DataSource;

  beforeAll(async () => {
    // logging: false — los errores de constraint son el resultado esperado de estas pruebas.
    db = new DataSource({
      ...buildTypeOrmOptions(process.env.DATABASE_URL as string),
      logging: false,
    });
    await db.initialize();
  });

  afterAll(async () => {
    await db.query(`DELETE FROM flights WHERE flight_number LIKE 'MIG-%'`);
    await db.destroy();
  });

  const insert = (n: string, origin: string, destination: string, price = 100) =>
    db.query(
      `INSERT INTO flights (flight_number, origin, destination, departure_time, arrival_time, base_price)
       VALUES ($1, $2, $3, now(), now() + interval '1 hour', $4) RETURNING id`,
      [n, origin, destination, price],
    );

  it('tiene el índice compuesto (origin, destination, departure_time)', async () => {
    const rows: { indexdef: string }[] = await db.query(
      `SELECT indexdef FROM pg_indexes WHERE tablename = 'flights'`,
    );
    expect(rows.map((r) => r.indexdef).join('\n')).toMatch(
      /\(origin, destination, departure_time\)/,
    );
  });

  it.each([
    ['origin = destination', () => insert('MIG-1', 'BOG', 'BOG')],
    ['IATA en minúsculas', () => insert('MIG-2', 'bog', 'MDE')],
    ['IATA con dígitos', () => insert('MIG-3', 'B0G', 'MDE')],
    ['base_price <= 0', () => insert('MIG-4', 'BOG', 'MDE', 0)],
  ])('rechaza %s', async (_label, run) => {
    await expect(run()).rejects.toThrow(/violates check constraint/);
  });

  it('flight_number es único y los asientos se borran en cascada', async () => {
    const [{ id }] = await insert('MIG-5', 'BOG', 'MDE');
    await expect(insert('MIG-5', 'MDE', 'BOG')).rejects.toThrow(/duplicate key/);

    const seat = `INSERT INTO seats (flight_id, seat_number, row_number, column_letter, seat_class)
                  VALUES ($1, '1A', 1, 'A', 'BUSINESS')`;
    await db.query(seat, [id]);
    await expect(db.query(seat, [id])).rejects.toThrow(/duplicate key/);

    await db.query(`DELETE FROM flights WHERE id = $1`, [id]);
    const [{ count }] = await db.query(
      `SELECT COUNT(*)::int AS count FROM seats WHERE flight_id = $1`,
      [id],
    );
    expect(count).toBe(0);
  });
});
