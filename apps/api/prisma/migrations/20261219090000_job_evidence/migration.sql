-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "providers"."member_activity_kind" ADD VALUE 'trip_started';
ALTER TYPE "providers"."member_activity_kind" ADD VALUE 'job_started';
ALTER TYPE "providers"."member_activity_kind" ADD VALUE 'evidence_added';

-- CreateTable
CREATE TABLE "booking"."job_evidence_photos" (
    "booking_id" UUID NOT NULL,
    "media_id" UUID NOT NULL,
    "added_by" UUID NOT NULL,
    "added_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "job_evidence_photos_pkey" PRIMARY KEY ("booking_id","media_id")
);

-- CreateTable
CREATE TABLE "booking"."job_notes" (
    "booking_id" UUID NOT NULL,
    "note" TEXT,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "job_notes_pkey" PRIMARY KEY ("booking_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "job_evidence_photos_media_id_key" ON "booking"."job_evidence_photos"("media_id");

-- CreateIndex
CREATE INDEX "job_evidence_photos_booking_id_added_at_idx" ON "booking"."job_evidence_photos"("booking_id", "added_at");

