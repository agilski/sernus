-- 6.1 Booking core: bookings (version-guarded) and their status history.
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "booking";

-- CreateEnum
CREATE TYPE "booking"."booking_status" AS ENUM ('quote_requested', 'quote_sent', 'deposit_due', 'pending', 'booked', 'on_the_way', 'on_progress', 'finished', 'completed', 'cancelled', 'expired');

-- CreateEnum
CREATE TYPE "booking"."booking_type" AS ENUM ('standard', 'quote');

-- CreateEnum
CREATE TYPE "booking"."booking_actor_kind" AS ENUM ('customer', 'member', 'system');

-- CreateTable
CREATE TABLE "booking"."bookings" (
    "id" UUID NOT NULL,
    "reference_no" TEXT NOT NULL,
    "type" "booking"."booking_type" NOT NULL,
    "customer_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "listing_id" UUID NOT NULL,
    "service_title" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" INTEGER NOT NULL,
    "total" BIGINT NOT NULL,
    "scheduled_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "all_day" BOOLEAN NOT NULL,
    "status" "booking"."booking_status" NOT NULL,
    "admin_fee" INTEGER NOT NULL,
    "admin_fee_waived" BOOLEAN NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking"."booking_status_history" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "from_status" "booking"."booking_status",
    "to_status" "booking"."booking_status" NOT NULL,
    "actor_kind" "booking"."booking_actor_kind" NOT NULL,
    "actor_id" UUID,
    "actor_role" TEXT,
    "reason" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "booking_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking"."reference_counters" (
    "month" TEXT NOT NULL,
    "last" INTEGER NOT NULL,

    CONSTRAINT "reference_counters_pkey" PRIMARY KEY ("month")
);

-- CreateIndex
CREATE UNIQUE INDEX "bookings_reference_no_key" ON "booking"."bookings"("reference_no");

-- CreateIndex
CREATE INDEX "bookings_org_id_status_scheduled_at_idx" ON "booking"."bookings"("org_id", "status", "scheduled_at");

-- CreateIndex
CREATE INDEX "bookings_customer_id_status_idx" ON "booking"."bookings"("customer_id", "status");

-- CreateIndex
CREATE INDEX "booking_status_history_booking_id_at_idx" ON "booking"."booking_status_history"("booking_id", "at");

-- AddForeignKey
ALTER TABLE "booking"."booking_status_history" ADD CONSTRAINT "booking_status_history_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"."bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Checks the domain also enforces.
ALTER TABLE "booking"."reference_counters" ADD CONSTRAINT "reference_counters_check" CHECK ("month" ~ '^[0-9]{4}$' AND "last" BETWEEN 1 AND 99999);
ALTER TABLE "booking"."bookings" ADD CONSTRAINT "bookings_quantity_check" CHECK ("quantity" >= 1);
ALTER TABLE "booking"."bookings" ADD CONSTRAINT "bookings_money_check" CHECK ("unit_price" >= 0 AND "admin_fee" >= 0 AND "total" = "unit_price"::bigint * "quantity");
ALTER TABLE "booking"."bookings" ADD CONSTRAINT "bookings_span_check" CHECK ("ends_at" > "scheduled_at");
ALTER TABLE "booking"."bookings" ADD CONSTRAINT "bookings_reference_no_check" CHECK ("reference_no" ~ '^SRN-[0-9]{4}-[0-9]{4,5}$');
