-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "providers"."provider_review_action" ADD VALUE 'suspended';
ALTER TYPE "providers"."provider_review_action" ADD VALUE 'reinstated';

-- AlterTable
ALTER TABLE "providers"."provider_orgs" ADD COLUMN     "suspended_at" TIMESTAMPTZ(3),
ADD COLUMN     "suspended_reason" TEXT;

-- A business suspended before reasons were recorded (none expected) gets a placeholder, so the check holds
UPDATE "providers"."provider_orgs"
SET "suspended_at" = now(), "suspended_reason" = 'Suspended by Sernus'
WHERE "status" = 'suspended';

-- The reason and time are set exactly while suspended (added by hand)
ALTER TABLE "providers"."provider_orgs" ADD CONSTRAINT "provider_orgs_suspension_check" CHECK (
  ("status" = 'suspended') = ("suspended_at" IS NOT NULL)
  AND ("suspended_at" IS NULL) = ("suspended_reason" IS NULL)
  AND ("suspended_reason" IS NULL OR char_length("suspended_reason") BETWEEN 1 AND 500)
);

-- Unconfirmed bookings cancelled because Sernus suspended the business (added by hand)
ALTER TABLE "booking"."booking_status_history" DROP CONSTRAINT "booking_status_history_reason_code_check";
ALTER TABLE "booking"."booking_status_history" ADD CONSTRAINT "booking_status_history_reason_code_check"
  CHECK ("reason_code" IS NULL OR "reason_code" IN ('changed_plans', 'found_another_provider', 'wrong_details', 'other', 'customer_not_there', 'technician_didnt_come', 'provider_suspended'));
