-- CreateEnum
CREATE TYPE "providers"."category_suggestion_decline_reason" AS ENUM ('existing_fits', 'not_offered', 'unclear', 'other');

-- AlterTable
ALTER TABLE "providers"."provider_orgs" ADD COLUMN     "suggestion_declined_at" TIMESTAMPTZ(3),
ADD COLUMN     "suggestion_declined_reason" "providers"."category_suggestion_decline_reason";

-- Hand-written (13.3, decided 2026-12-24): a decline has its reason and time together, and only
-- while the business has no pending suggestion.
ALTER TABLE "providers"."provider_orgs"
  ADD CONSTRAINT "provider_orgs_suggestion_declined_check" CHECK (
    ("suggestion_declined_reason" IS NULL) = ("suggestion_declined_at" IS NULL)
    AND ("suggestion_declined_reason" IS NULL OR "suggested_category" IS NULL)
  );

-- The S01 list reads businesses with a suggestion.
CREATE INDEX "provider_orgs_suggested_category_idx" ON "providers"."provider_orgs" ("created_at") WHERE "suggested_category" IS NOT NULL;
