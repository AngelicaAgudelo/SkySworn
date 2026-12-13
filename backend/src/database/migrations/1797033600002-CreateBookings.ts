import type { MigrationInterface, QueryRunner } from 'typeorm';

/** HU3 bookings (Q1: TypeORM instead of the spec's Prisma). Card number and CVV are never stored. */
export class CreateBookings1797033600002 implements MigrationInterface {
  name = 'CreateBookings1797033600002';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "card_brand" AS ENUM ('VISA', 'MASTERCARD', 'AMEX', 'OTHER')`,
    );
    await queryRunner.query(`CREATE TYPE "booking_status" AS ENUM ('CONFIRMED')`);
    // flight_id and seat_id keep the default NO ACTION: a booked flight or seat cannot be deleted.
    await queryRunner.query(`
      CREATE TABLE "bookings" (
        "id"                 uuid             NOT NULL DEFAULT gen_random_uuid(),
        "pnr_code"           varchar(6)       NOT NULL,
        "flight_id"          uuid             NOT NULL,
        "idempotency_key"    uuid             NOT NULL,
        "session_hash"       varchar(64)      NOT NULL,
        "contact_email"      varchar(254)     NOT NULL,
        "status"             "booking_status" NOT NULL DEFAULT 'CONFIRMED',
        "seats_subtotal_cop" integer          NOT NULL,
        "baggage_total_cop"  integer          NOT NULL,
        "total_amount_cop"   integer          NOT NULL,
        "card_brand"         "card_brand"     NOT NULL,
        "card_last4"         char(4)          NOT NULL,
        "created_at"         timestamptz      NOT NULL DEFAULT now(),
        CONSTRAINT "pk_bookings" PRIMARY KEY ("id"),
        CONSTRAINT "uq_bookings_pnr_code" UNIQUE ("pnr_code"),
        CONSTRAINT "uq_bookings_idempotency_key" UNIQUE ("idempotency_key"),
        CONSTRAINT "fk_bookings_flight" FOREIGN KEY ("flight_id") REFERENCES "flights" ("id"),
        CONSTRAINT "ck_bookings_pnr_code" CHECK ("pnr_code" ~ '^[A-HJ-NP-Z2-9]{6}$'),
        CONSTRAINT "ck_bookings_card_last4" CHECK ("card_last4" ~ '^[0-9]{4}$'),
        CONSTRAINT "ck_bookings_amounts" CHECK (
          "seats_subtotal_cop" >= 0 AND "baggage_total_cop" >= 0 AND "total_amount_cop" >= 0),
        CONSTRAINT "ck_bookings_total" CHECK (
          "total_amount_cop" = "seats_subtotal_cop" + "baggage_total_cop")
      )`);
    await queryRunner.query(`
      CREATE TABLE "booking_items" (
        "id"                  uuid         NOT NULL DEFAULT gen_random_uuid(),
        "booking_id"          uuid         NOT NULL,
        "seat_id"             uuid         NOT NULL,
        "passenger_full_name" varchar(80)  NOT NULL,
        "passenger_document"  varchar(20)  NOT NULL,
        "seat_price_cop"      integer      NOT NULL,
        "extra_baggage_count" smallint     NOT NULL DEFAULT 0,
        "baggage_fee_cop"     integer      NOT NULL DEFAULT 0,
        CONSTRAINT "pk_booking_items" PRIMARY KEY ("id"),
        CONSTRAINT "fk_booking_items_booking" FOREIGN KEY ("booking_id")
          REFERENCES "bookings" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_booking_items_seat" FOREIGN KEY ("seat_id") REFERENCES "seats" ("id"),
        CONSTRAINT "uq_booking_items_seat_id" UNIQUE ("seat_id"),
        CONSTRAINT "ck_booking_items_extra_baggage_count" CHECK (
          "extra_baggage_count" BETWEEN 0 AND 2),
        CONSTRAINT "ck_booking_items_amounts" CHECK (
          "seat_price_cop" >= 0 AND "baggage_fee_cop" >= 0)
      )`);
    await queryRunner.query(
      `CREATE INDEX "ix_booking_items_booking_id" ON "booking_items" ("booking_id")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "booking_items"`);
    await queryRunner.query(`DROP TABLE "bookings"`);
    await queryRunner.query(`DROP TYPE "booking_status"`);
    await queryRunner.query(`DROP TYPE "card_brand"`);
  }
}
