-- 12.3 Accept and deposit (decided 2026-12-31): a quote's deposit is paid through billing.payments with no invoice.

-- CreateEnum
CREATE TYPE "billing"."payment_purpose" AS ENUM ('invoice', 'deposit');

-- DropForeignKey
ALTER TABLE "billing"."payments" DROP CONSTRAINT "payments_invoice_id_fkey";

-- AlterTable
ALTER TABLE "billing"."payments" ADD COLUMN     "purpose" "billing"."payment_purpose" NOT NULL DEFAULT 'invoice',
ALTER COLUMN "invoice_id" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "payments_booking_id_submitted_at_idx" ON "billing"."payments"("booking_id", "submitted_at");

-- AddForeignKey
ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing"."invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A deposit payment has no invoice; an invoice payment always has one.
ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_purpose_invoice_check" CHECK (("purpose" = 'invoice') = ("invoice_id" IS NOT NULL));

-- At most one deposit proof waits per booking.
CREATE UNIQUE INDEX "payments_one_open_deposit_key" ON "billing"."payments"("booking_id") WHERE "purpose" = 'deposit' AND "status" = 'pending';
