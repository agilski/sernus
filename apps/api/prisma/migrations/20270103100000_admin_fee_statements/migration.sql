-- 13.2 Admin fee statements (decided 2026-12-23): monthly statements on the WIB calendar, their lines and ADM-YYMM-NNNN counters; providers' bookings pause while one is unpaid 7 days past its due date.
-- CreateEnum
CREATE TYPE "billing"."statement_status" AS ENUM ('waived', 'due', 'proof_sent', 'overdue', 'paid');

-- CreateEnum
CREATE TYPE "billing"."statement_line_kind" AS ENUM ('admin_fee', 'sernus_refund');

-- AlterTable
ALTER TABLE "providers"."provider_orgs" ADD COLUMN     "bookings_paused" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "billing"."admin_fee_statements" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "fees_total" INTEGER NOT NULL,
    "booking_count" INTEGER NOT NULL,
    "sernus_refunds_total" INTEGER NOT NULL,
    "amount_due" INTEGER NOT NULL,
    "due_on" DATE NOT NULL,
    "status" "billing"."statement_status" NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "reminders_sent" INTEGER NOT NULL DEFAULT 0,
    "proof_media_id" UUID,
    "proof_sent_at" TIMESTAMPTZ(3),
    "proof_sent_by" UUID,
    "rejection_reason" TEXT,
    "rejected_at" TIMESTAMPTZ(3),
    "rejected_by" UUID,
    "overdue_since" TIMESTAMPTZ(3),
    "bookings_paused_at" TIMESTAMPTZ(3),
    "paid_at" TIMESTAMPTZ(3),
    "paid_by" UUID,

    CONSTRAINT "admin_fee_statements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."admin_fee_statement_lines" (
    "id" UUID NOT NULL,
    "statement_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" "billing"."statement_line_kind" NOT NULL,
    "booking_id" UUID,
    "report_id" UUID,
    "reference" TEXT NOT NULL,
    "title" TEXT,
    "amount" INTEGER NOT NULL,
    "waived" BOOLEAN NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_fee_statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."statement_counters" (
    "month" TEXT NOT NULL,
    "last" INTEGER NOT NULL,

    CONSTRAINT "statement_counters_pkey" PRIMARY KEY ("month")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_fee_statements_reference_key" ON "billing"."admin_fee_statements"("reference");

-- CreateIndex
CREATE INDEX "admin_fee_statements_status_idx" ON "billing"."admin_fee_statements"("status");

-- CreateIndex
CREATE INDEX "admin_fee_statements_month_idx" ON "billing"."admin_fee_statements"("month");

-- CreateIndex
CREATE UNIQUE INDEX "admin_fee_statements_org_id_month_key" ON "billing"."admin_fee_statements"("org_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "admin_fee_statement_lines_statement_id_position_key" ON "billing"."admin_fee_statement_lines"("statement_id", "position");

-- AddForeignKey
ALTER TABLE "billing"."admin_fee_statement_lines" ADD CONSTRAINT "admin_fee_statement_lines_statement_id_fkey" FOREIGN KEY ("statement_id") REFERENCES "billing"."admin_fee_statements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A statement's money and status stay consistent (added by hand)
ALTER TABLE "billing"."admin_fee_statements" ADD CONSTRAINT "admin_fee_statements_state_check" CHECK (
  "month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
  AND "fees_total" >= 0
  AND "sernus_refunds_total" >= 0
  AND "booking_count" >= 0
  AND "amount_due" = "fees_total" + "sernus_refunds_total"
  AND ("status" = 'waived') = ("amount_due" = 0)
  AND ("status" = 'paid') = ("paid_at" IS NOT NULL)
  AND ("paid_at" IS NULL) = ("paid_by" IS NULL)
  AND ("status" <> 'proof_sent' OR ("proof_media_id" IS NOT NULL AND "proof_sent_at" IS NOT NULL))
  AND ("status" <> 'overdue' OR "overdue_since" IS NOT NULL)
  AND ("rejection_reason" IS NULL) = ("rejected_at" IS NULL)
  AND "reminders_sent" BETWEEN 0 AND 2
  AND "version" >= 0
);

-- A fee line points at its booking, a Sernus refund line at its report (added by hand)
ALTER TABLE "billing"."admin_fee_statement_lines" ADD CONSTRAINT "admin_fee_statement_lines_kind_check" CHECK (
  "amount" >= 0
  AND ("kind" <> 'admin_fee' OR ("booking_id" IS NOT NULL AND "report_id" IS NULL))
  AND ("kind" <> 'sernus_refund' OR ("report_id" IS NOT NULL AND NOT "waived"))
);
