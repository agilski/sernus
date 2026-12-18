-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "reviews";

-- CreateEnum
CREATE TYPE "reviews"."review_flag_reason" AS ENUM ('rude_or_threatening', 'not_a_real_booking', 'personal_details', 'other');

-- CreateEnum
CREATE TYPE "reviews"."review_flag_decision" AS ENUM ('kept', 'hidden');

-- CreateTable
CREATE TABLE "reviews"."reviews" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "service_title" TEXT NOT NULL,
    "rating" SMALLINT NOT NULL,
    "comment" TEXT,
    "posted_at" TIMESTAMPTZ(3) NOT NULL,
    "edited_at" TIMESTAMPTZ(3),
    "reply" TEXT,
    "reply_by" UUID,
    "replied_at" TIMESTAMPTZ(3),
    "reply_edited_at" TIMESTAMPTZ(3),
    "hidden_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews"."review_flags" (
    "id" UUID NOT NULL,
    "review_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "reason" "reviews"."review_flag_reason" NOT NULL,
    "note" TEXT,
    "flagged_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "decision" "reviews"."review_flag_decision",
    "decided_at" TIMESTAMPTZ(3),

    CONSTRAINT "review_flags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "reviews_booking_id_key" ON "reviews"."reviews"("booking_id");

-- CreateIndex
CREATE INDEX "reviews_org_id_posted_at_id_idx" ON "reviews"."reviews"("org_id", "posted_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "review_flags_review_id_created_at_idx" ON "reviews"."review_flags"("review_id", "created_at");

-- CreateIndex
CREATE INDEX "review_flags_decision_created_at_idx" ON "reviews"."review_flags"("decision", "created_at");

-- AddForeignKey
ALTER TABLE "reviews"."review_flags" ADD CONSTRAINT "review_flags_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "reviews"."reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Whole stars only, 1 to 5.
ALTER TABLE "reviews"."reviews" ADD CONSTRAINT "reviews_rating_check" CHECK ("rating" BETWEEN 1 AND 5);
