-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "billing";

-- AlterEnum
ALTER TYPE "providers"."member_activity_kind" ADD VALUE IF NOT EXISTS 'finished';

-- CreateEnum
CREATE TYPE "billing"."invoice_status" AS ENUM ('draft', 'issued', 'paid');

-- CreateTable
CREATE TABLE "billing"."invoices" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "status" "billing"."invoice_status" NOT NULL,
    "version" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "admin_fee" INTEGER NOT NULL,
    "admin_fee_waived" BOOLEAN NOT NULL,
    "issued_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by" UUID NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."invoice_revisions" (
    "invoice_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "subtotal" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "issued_by" UUID NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "invoice_revisions_pkey" PRIMARY KEY ("invoice_id","revision")
);

-- CreateTable
CREATE TABLE "billing"."invoice_lines" (
    "invoice_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "unit_price" INTEGER NOT NULL,

    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("invoice_id","revision","position")
);

-- CreateIndex
CREATE UNIQUE INDEX "invoices_booking_id_key" ON "billing"."invoices"("booking_id");

-- CreateIndex
CREATE INDEX "invoices_org_id_idx" ON "billing"."invoices"("org_id");

-- CreateIndex
CREATE INDEX "invoices_customer_id_idx" ON "billing"."invoices"("customer_id");

-- AddForeignKey
ALTER TABLE "billing"."invoice_revisions" ADD CONSTRAINT "invoice_revisions_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing"."invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_revision_fkey" FOREIGN KEY ("invoice_id", "revision") REFERENCES "billing"."invoice_revisions"("invoice_id", "revision") ON DELETE CASCADE ON UPDATE CASCADE;


-- A draft is revision 0 and not sent; a sent or paid invoice has revision 1 or more and a sent time.
ALTER TABLE "billing"."invoices" ADD CONSTRAINT "invoices_state_check" CHECK ("version" >= 0 AND "admin_fee" >= 0 AND ("status" = 'draft') = ("revision" = 0) AND ("status" = 'draft') = ("issued_at" IS NULL));
-- Money and quantities as the invoice rules allow (whole Rupiah, 1 to 999 per line).
ALTER TABLE "billing"."invoice_revisions" ADD CONSTRAINT "invoice_revisions_amounts_check" CHECK ("revision" >= 0 AND "subtotal" > 0 AND "total" >= "subtotal");
ALTER TABLE "billing"."invoice_lines" ADD CONSTRAINT "invoice_lines_amounts_check" CHECK ("qty" BETWEEN 1 AND 999 AND "unit_price" >= 0 AND "position" >= 0);
