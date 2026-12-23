-- CreateEnum
CREATE TYPE "reviews"."review_flag_action" AS ENUM ('asked', 'hidden', 'kept', 'unhidden');

-- AlterTable
ALTER TABLE "reviews"."review_flags" ADD COLUMN     "asked_at" TIMESTAMPTZ(3),
ADD COLUMN     "asked_until" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "reviews"."review_flag_actions" (
    "id" UUID NOT NULL,
    "flag_id" UUID NOT NULL,
    "action" "reviews"."review_flag_action" NOT NULL,
    "admin_id" UUID NOT NULL,
    "customer_note" TEXT,
    "provider_note" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "review_flag_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "review_flag_actions_flag_id_at_idx" ON "reviews"."review_flag_actions"("flag_id", "at");

-- AddForeignKey
ALTER TABLE "reviews"."review_flag_actions" ADD CONSTRAINT "review_flag_actions_flag_id_fkey" FOREIGN KEY ("flag_id") REFERENCES "reviews"."review_flags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written checks (13.3): an ask has both times, the deadline after it; a decision has its time;
-- Sernus's notes are 1-500 characters when given.
ALTER TABLE "reviews"."review_flags" ADD CONSTRAINT "review_flags_asked_check"
  CHECK ((asked_at IS NULL) = (asked_until IS NULL) AND (asked_until IS NULL OR asked_until > asked_at));
ALTER TABLE "reviews"."review_flags" ADD CONSTRAINT "review_flags_decided_check"
  CHECK ((decision IS NULL) = (decided_at IS NULL));
ALTER TABLE "reviews"."review_flag_actions" ADD CONSTRAINT "review_flag_actions_notes_check"
  CHECK ((customer_note IS NULL OR char_length(customer_note) BETWEEN 1 AND 500)
     AND (provider_note IS NULL OR char_length(provider_note) BETWEEN 1 AND 500));
