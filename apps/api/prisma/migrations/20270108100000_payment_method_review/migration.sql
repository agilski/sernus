-- CreateEnum
CREATE TYPE "providers"."payment_method_review" AS ENUM ('approved', 'pending');

-- CreateEnum
CREATE TYPE "providers"."payment_method_reject_reason" AS ENUM ('name_mismatch', 'wrong_details', 'qris_unreadable', 'other');

-- AlterTable
ALTER TABLE "providers"."payment_methods" ADD COLUMN     "review" "providers"."payment_method_review" NOT NULL DEFAULT 'approved';

-- CreateTable
CREATE TABLE "providers"."payment_method_rejections" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "kind" "providers"."PaymentMethodKind" NOT NULL,
    "bank" TEXT,
    "account_number_last4" TEXT,
    "reason" "providers"."payment_method_reject_reason" NOT NULL,
    "note" TEXT,
    "admin_id" UUID NOT NULL,
    "rejected_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_method_rejections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_method_rejections_org_id_rejected_at_idx" ON "providers"."payment_method_rejections"("org_id", "rejected_at");

-- CreateIndex
CREATE INDEX "payment_method_rejections_rejected_at_idx" ON "providers"."payment_method_rejections"("rejected_at");

-- AddForeignKey
ALTER TABLE "providers"."payment_method_rejections" ADD CONSTRAINT "payment_method_rejections_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "providers"."provider_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written (13.3): a method waiting for Sernus is never the main account customers pay into.
ALTER TABLE "providers"."payment_methods" ADD CONSTRAINT "payment_methods_review_check" CHECK (
  NOT ("review" = 'pending' AND "is_main")
);

-- A rejection keeps the bank and the last 4 digits of an account, nothing of a QRIS; the note is optional, 1–500 characters.
ALTER TABLE "providers"."payment_method_rejections" ADD CONSTRAINT "payment_method_rejections_fields_check" CHECK (
  (("kind" = 'bank' AND "bank" IS NOT NULL AND "account_number_last4" IS NOT NULL AND char_length("account_number_last4") BETWEEN 1 AND 4)
    OR ("kind" = 'qris' AND "bank" IS NULL AND "account_number_last4" IS NULL))
  AND ("note" IS NULL OR char_length("note") BETWEEN 1 AND 500)
);
