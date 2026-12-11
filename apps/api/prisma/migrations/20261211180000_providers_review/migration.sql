-- CreateEnum
CREATE TYPE "providers"."provider_review_action" AS ENUM ('submitted', 'approved', 'changes_requested', 'rejected', 'reopened');

-- CreateEnum
CREATE TYPE "providers"."provider_rejection_reason" AS ENUM ('fake_business', 'service_not_allowed', 'id_mismatch', 'other');

-- AlterTable
ALTER TABLE "providers"."provider_orgs" ADD COLUMN     "submitted_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "providers"."provider_reviews" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "action" "providers"."provider_review_action" NOT NULL,
    "actor_id" UUID NOT NULL,
    "reason" "providers"."provider_rejection_reason",
    "note" TEXT,
    "steps" JSONB NOT NULL DEFAULT '[]',
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "provider_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "provider_reviews_org_id_at_idx" ON "providers"."provider_reviews"("org_id", "at");

-- CreateIndex
CREATE INDEX "provider_orgs_status_submitted_at_idx" ON "providers"."provider_orgs"("status", "submitted_at");

-- AddForeignKey
ALTER TABLE "providers"."provider_reviews" ADD CONSTRAINT "provider_reviews_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "providers"."provider_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written: what each review line carries.
ALTER TABLE "providers"."provider_reviews"
  ADD CONSTRAINT "provider_reviews_reason_check" CHECK (("action" = 'rejected') = ("reason" IS NOT NULL)),
  ADD CONSTRAINT "provider_reviews_steps_check" CHECK (
    jsonb_typeof("steps") = 'array'
    AND (("action" = 'changes_requested') = (jsonb_array_length("steps") > 0))
  ),
  ADD CONSTRAINT "provider_reviews_note_check" CHECK ("action" <> 'reopened' OR "note" IS NOT NULL);

-- Hand-written: history isn't rewritten (rows only go with their business).
CREATE FUNCTION "providers"."provider_reviews_no_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'provider_reviews is append-only';
END;
$$;

CREATE TRIGGER "provider_reviews_no_update"
  BEFORE UPDATE ON "providers"."provider_reviews"
  FOR EACH ROW EXECUTE FUNCTION "providers"."provider_reviews_no_update"();

-- Hand-written: businesses put in review or live before this step (tests, support) get a time.
UPDATE "providers"."provider_orgs" SET "submitted_at" = "created_at" WHERE "status" = 'in_review' AND "submitted_at" IS NULL;
UPDATE "providers"."provider_orgs" SET "approved_at" = "created_at" WHERE "status" IN ('live', 'suspended') AND "approved_at" IS NULL;

-- Hand-written: a business waiting for review was submitted; a live or suspended one was approved.
ALTER TABLE "providers"."provider_orgs"
  ADD CONSTRAINT "provider_orgs_submitted_check" CHECK ("status" <> 'in_review' OR "submitted_at" IS NOT NULL),
  ADD CONSTRAINT "provider_orgs_approved_check" CHECK ("status" NOT IN ('live', 'suspended') OR "approved_at" IS NOT NULL);
