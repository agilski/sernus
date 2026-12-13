-- 5.4 Slot holds: a booking's slot from Submit until it is declined, cancelled or auto-cancelled.
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "scheduling";

-- CreateEnum
CREATE TYPE "scheduling"."slot_release_reason" AS ENUM ('cancelled', 'declined', 'auto_cancelled');

-- CreateTable
CREATE TABLE "scheduling"."slot_holds" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "start_at" TIMESTAMPTZ(3) NOT NULL,
    "end_at" TIMESTAMPTZ(3) NOT NULL,
    "all_day" BOOLEAN NOT NULL,
    "held_at" TIMESTAMPTZ(3) NOT NULL,
    "released_at" TIMESTAMPTZ(3),
    "release_reason" "scheduling"."slot_release_reason",

    CONSTRAINT "slot_holds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "slot_holds_org_id_start_at_idx" ON "scheduling"."slot_holds"("org_id", "start_at");


-- One active hold per booking (a rescheduled booking releases its old hold and takes a new one).
CREATE UNIQUE INDEX "slot_holds_booking_active_key" ON "scheduling"."slot_holds"("booking_id") WHERE "released_at" IS NULL;
-- A hold ends after it starts.
ALTER TABLE "scheduling"."slot_holds" ADD CONSTRAINT "slot_holds_span_check" CHECK ("end_at" > "start_at");
