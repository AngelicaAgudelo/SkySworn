import type { MigrationInterface, QueryRunner } from 'typeorm';

/** T1.2 — tabla `seats` (mapa de asientos por vuelo; solo estados persistentes). */
export class CreateSeats1797033600001 implements MigrationInterface {
  name = 'CreateSeats1797033600001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "seat_class" AS ENUM ('ECONOMY', 'BUSINESS')`);
    await queryRunner.query(`CREATE TYPE "seat_status" AS ENUM ('AVAILABLE', 'BOOKED')`);
    await queryRunner.query(`
      CREATE TABLE "seats" (
        "id"             uuid          NOT NULL DEFAULT gen_random_uuid(),
        "flight_id"      uuid          NOT NULL,
        "seat_number"    varchar(4)    NOT NULL,
        "row_number"     smallint      NOT NULL,
        "column_letter"  char(1)       NOT NULL,
        "seat_class"     "seat_class"  NOT NULL,
        "price_modifier" numeric(5,2)  NOT NULL DEFAULT 1,
        "status"         "seat_status" NOT NULL DEFAULT 'AVAILABLE',
        "version"        integer       NOT NULL DEFAULT 1,
        CONSTRAINT "pk_seats" PRIMARY KEY ("id"),
        CONSTRAINT "fk_seats_flight" FOREIGN KEY ("flight_id")
          REFERENCES "flights" ("id") ON DELETE CASCADE,
        CONSTRAINT "uq_seats_flight_seat_number" UNIQUE ("flight_id", "seat_number"),
        CONSTRAINT "ck_seats_row_number" CHECK ("row_number" > 0),
        CONSTRAINT "ck_seats_column_letter" CHECK ("column_letter" ~ '^[A-Z]$'),
        CONSTRAINT "ck_seats_price_modifier" CHECK ("price_modifier" > 0)
      )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "seats"`);
    await queryRunner.query(`DROP TYPE "seat_status"`);
    await queryRunner.query(`DROP TYPE "seat_class"`);
  }
}
