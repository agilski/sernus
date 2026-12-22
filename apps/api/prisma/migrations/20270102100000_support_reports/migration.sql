-- 13.1 Reports and disputes (decided 2026-12-22): the support schema, Sernus-voided payments and the invoice's one reopen.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "support";

-- CreateEnum
CREATE TYPE "support"."reporter_side" AS ENUM ('customer', 'provider');

-- CreateEnum
CREATE TYPE "support"."report_subject_kind" AS ENUM ('booking', 'chat', 'provider', 'none');

-- CreateEnum
CREATE TYPE "support"."report_status" AS ENUM ('sent', 'reviewing', 'waiting', 'resolved');

-- CreateEnum
CREATE TYPE "support"."report_thread" AS ENUM ('reporter', 'counterpart');

-- CreateEnum
CREATE TYPE "support"."refund_request_status" AS ENUM ('requested', 'refunded', 'missed', 'sernus_paid');

-- AlterEnum
ALTER TYPE "billing"."payment_status" ADD VALUE 'voided';

-- AlterTable
ALTER TABLE "billing"."invoices" ADD COLUMN     "reopened_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "support"."reports" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "reporter_id" UUID NOT NULL,
    "reporter_side" "support"."reporter_side" NOT NULL,
    "org_id" UUID,
    "subject_kind" "support"."report_subject_kind" NOT NULL,
    "booking_id" UUID,
    "thread_id" UUID,
    "customer_id" UUID,
    "payment_id" UUID,
    "open_key" TEXT,
    "reason" TEXT NOT NULL,
    "text" VARCHAR(2000) NOT NULL,
    "status" "support"."report_status" NOT NULL,
    "counterpart_asked" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL,
    "sent_at" TIMESTAMPTZ(3) NOT NULL,
    "resolved_at" TIMESTAMPTZ(3),
    "resolved_by" UUID,
    "resolution" VARCHAR(1000),

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support"."report_messages" (
    "id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "thread" "support"."report_thread" NOT NULL,
    "author" TEXT NOT NULL,
    "author_id" UUID NOT NULL,
    "text" VARCHAR(2000) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "report_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support"."report_refunds" (
    "id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "pay_by" DATE NOT NULL,
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "time_zone" TEXT NOT NULL,
    "status" "support"."refund_request_status" NOT NULL,
    "requested_by" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ(3) NOT NULL,
    "proof_media_id" UUID,
    "paid_by" UUID,
    "paid_at" TIMESTAMPTZ(3),

    CONSTRAINT "report_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support"."report_counters" (
    "month" TEXT NOT NULL,
    "last" INTEGER NOT NULL,

    CONSTRAINT "report_counters_pkey" PRIMARY KEY ("month")
);

-- CreateIndex
CREATE UNIQUE INDEX "reports_reference_key" ON "support"."reports"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "reports_payment_id_key" ON "support"."reports"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "reports_open_key_key" ON "support"."reports"("open_key");

-- CreateIndex
CREATE INDEX "reports_reporter_id_sent_at_idx" ON "support"."reports"("reporter_id", "sent_at" DESC);

-- CreateIndex
CREATE INDEX "reports_status_sent_at_idx" ON "support"."reports"("status", "sent_at");

-- CreateIndex
CREATE INDEX "reports_org_id_idx" ON "support"."reports"("org_id");

-- CreateIndex
CREATE INDEX "reports_customer_id_idx" ON "support"."reports"("customer_id");

-- CreateIndex
CREATE INDEX "reports_booking_id_idx" ON "support"."reports"("booking_id");

-- CreateIndex
CREATE INDEX "report_messages_report_id_created_at_idx" ON "support"."report_messages"("report_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "report_refunds_report_id_key" ON "support"."report_refunds"("report_id");

-- CreateIndex
CREATE UNIQUE INDEX "report_refunds_proof_media_id_key" ON "support"."report_refunds"("proof_media_id");

-- CreateIndex
CREATE INDEX "report_refunds_org_id_status_paid_at_idx" ON "support"."report_refunds"("org_id", "status", "paid_at");

-- AddForeignKey
ALTER TABLE "support"."report_messages" ADD CONSTRAINT "report_messages_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "support"."reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support"."report_refunds" ADD CONSTRAINT "report_refunds_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "support"."reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

