-- CreateEnum
CREATE TYPE "billing"."refund_status" AS ENUM ('none', 'due', 'refunded');

-- CreateEnum
CREATE TYPE "billing"."refund_asked_by" AS ENUM ('customer', 'provider');

-- AlterTable
ALTER TABLE "billing"."invoices" ADD COLUMN     "deposit_paid" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "billing"."refunds" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "deposit" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "asked_by" "billing"."refund_asked_by" NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3) NOT NULL,
    "cancelled_by" UUID NOT NULL,
    "status" "billing"."refund_status" NOT NULL,
    "due_by" TIMESTAMPTZ(3),
    "proof_media_id" UUID,
    "refunded_at" TIMESTAMPTZ(3),
    "refunded_by" UUID,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "refunds_booking_id_key" ON "billing"."refunds"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_proof_media_id_key" ON "billing"."refunds"("proof_media_id");

-- CreateIndex
CREATE INDEX "refunds_org_id_status_idx" ON "billing"."refunds"("org_id", "status");

-- CreateIndex
CREATE INDEX "refunds_customer_id_idx" ON "billing"."refunds"("customer_id");
