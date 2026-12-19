-- CreateEnum
CREATE TYPE "booking"."quote_terms_template" AS ENUM ('flexible', 'standard', 'strict', 'saved', 'custom');

-- CreateTable
CREATE TABLE "booking"."quotes" (
    "booking_id" UUID NOT NULL,
    "revision" SMALLINT NOT NULL,
    "lines" JSONB NOT NULL,
    "schedule" JSONB NOT NULL,
    "deposit_percent" SMALLINT,
    "terms_template" "booking"."quote_terms_template" NOT NULL,
    "terms_body" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "sent_at" TIMESTAMPTZ(3) NOT NULL,
    "sent_by" UUID NOT NULL,

    CONSTRAINT "quotes_pkey" PRIMARY KEY ("booking_id","revision")
);

-- CreateTable
CREATE TABLE "booking"."saved_terms" (
    "org_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by" UUID NOT NULL,

    CONSTRAINT "saved_terms_pkey" PRIMARY KEY ("org_id")
);

-- AddForeignKey
ALTER TABLE "booking"."quotes" ADD CONSTRAINT "quotes_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"."bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Deposit off, or 10–50 % in steps of 10 (decided 2026-11-25); revisions count from 1.
ALTER TABLE "booking"."quotes" ADD CONSTRAINT "quotes_deposit_percent_check" CHECK ("deposit_percent" IS NULL OR "deposit_percent" IN (10, 20, 30, 40, 50));
ALTER TABLE "booking"."quotes" ADD CONSTRAINT "quotes_revision_check" CHECK ("revision" >= 1);
