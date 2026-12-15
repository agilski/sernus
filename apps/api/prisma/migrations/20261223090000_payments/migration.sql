-- CreateEnum
CREATE TYPE "billing"."payment_method" AS ENUM ('bank_transfer', 'qris', 'cash');

-- CreateEnum
CREATE TYPE "billing"."payment_status" AS ENUM ('pending', 'confirmed', 'rejected', 'not_received');

-- CreateEnum
CREATE TYPE "billing"."payment_reject_reason" AS ENUM ('amount_mismatch', 'unreadable', 'not_received', 'other');

-- CreateEnum
CREATE TYPE "billing"."cash_not_received_reason" AS ENUM ('none', 'less', 'other');

-- AlterTable
ALTER TABLE "billing"."invoices" ADD COLUMN     "allows_cash" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "reminded_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "billing"."payments" (
    "id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "method" "billing"."payment_method" NOT NULL,
    "amount" INTEGER NOT NULL,
    "proof_media_id" UUID,
    "status" "billing"."payment_status" NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL,
    "decided_at" TIMESTAMPTZ(3),
    "decided_by" UUID,
    "reject_reason" "billing"."payment_reject_reason",
    "cash_not_received_reason" "billing"."cash_not_received_reason",
    "note" VARCHAR(200),

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payments_proof_media_id_key" ON "billing"."payments"("proof_media_id");

-- CreateIndex
CREATE INDEX "payments_invoice_id_submitted_at_idx" ON "billing"."payments"("invoice_id", "submitted_at");

-- CreateIndex
CREATE INDEX "payments_org_id_idx" ON "billing"."payments"("org_id");

-- CreateIndex
CREATE INDEX "payments_customer_id_idx" ON "billing"."payments"("customer_id");

-- AddForeignKey
ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing"."invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One open payment per invoice: pending, or cash not received while Sernus looks into it (added by hand)
CREATE UNIQUE INDEX "payments_one_open_key" ON "billing"."payments"("invoice_id") WHERE "status" IN ('pending', 'not_received');

-- A payment's shape follows its method and status (added by hand)
ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_state_check" CHECK (
  "amount" > 0
  AND ("method" = 'cash') = ("proof_media_id" IS NULL)
  AND ("status" = 'pending') = ("decided_at" IS NULL)
  AND ("decided_at" IS NULL) = ("decided_by" IS NULL)
  AND ("status" = 'rejected') = ("reject_reason" IS NOT NULL)
  AND ("status" = 'not_received') = ("cash_not_received_reason" IS NOT NULL)
  AND ("status" <> 'not_received' OR "method" = 'cash')
  AND ("status" <> 'rejected' OR "method" <> 'cash')
);
