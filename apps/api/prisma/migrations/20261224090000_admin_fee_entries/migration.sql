-- CreateTable
CREATE TABLE "billing"."admin_fee_entries" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "waived" BOOLEAN NOT NULL,
    "completed_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_fee_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_fee_entries_booking_id_key" ON "billing"."admin_fee_entries"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_fee_entries_invoice_id_key" ON "billing"."admin_fee_entries"("invoice_id");

-- CreateIndex
CREATE INDEX "admin_fee_entries_org_id_completed_at_idx" ON "billing"."admin_fee_entries"("org_id", "completed_at");


-- Rp 0 exactly while waived (added by hand)
ALTER TABLE "billing"."admin_fee_entries" ADD CONSTRAINT "admin_fee_entries_amount_check" CHECK ("amount" >= 0 AND ("waived" = false OR "amount" = 0));
