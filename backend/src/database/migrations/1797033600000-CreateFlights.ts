import type { MigrationInterface, QueryRunner } from 'typeorm';

/** T1.1 — tabla `flights` con integridad en la BD (no solo en la API). */
export class CreateFlights1797033600000 implements MigrationInterface {
  name = 'CreateFlights1797033600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "flight_status" AS ENUM ('SCHEDULED', 'DELAYED', 'CANCELLED', 'SOLD_OUT')`,
    );
    await queryRunner.query(`
      CREATE TABLE "flights" (
        "id"             uuid          NOT NULL DEFAULT gen_random_uuid(),
        "flight_number"  varchar(16)   NOT NULL,
        "origin"         char(3)       NOT NULL,
        "destination"    char(3)       NOT NULL,
        "departure_time" timestamptz   NOT NULL,
        "arrival_time"   timestamptz   NOT NULL,
        "base_price"     numeric(12,2) NOT NULL,
        "status"         "flight_status" NOT NULL DEFAULT 'SCHEDULED',
        "created_at"     timestamptz   NOT NULL DEFAULT now(),
        "updated_at"     timestamptz   NOT NULL DEFAULT now(),
        CONSTRAINT "pk_flights" PRIMARY KEY ("id"),
        CONSTRAINT "uq_flights_flight_number" UNIQUE ("flight_number"),
        CONSTRAINT "ck_flights_origin_iata" CHECK ("origin" ~ '^[A-Z]{3}$'),
        CONSTRAINT "ck_flights_destination_iata" CHECK ("destination" ~ '^[A-Z]{3}$'),
        CONSTRAINT "ck_flights_route" CHECK ("origin" <> "destination"),
        CONSTRAINT "ck_flights_times" CHECK ("arrival_time" > "departure_time"),
        CONSTRAINT "ck_flights_base_price" CHECK ("base_price" > 0)
      )`);
    await queryRunner.query(
      `CREATE INDEX "ix_flights_route_departure" ON "flights" ("origin", "destination", "departure_time")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "flights"`);
    await queryRunner.query(`DROP TYPE "flight_status"`);
  }
}
