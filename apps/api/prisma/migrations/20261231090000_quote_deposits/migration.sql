-- 12.3 Accept and deposit (decided 2026-12-31): an accepted quote's deposit on the booking.
ALTER TABLE "booking"."bookings"
  ADD COLUMN "deposit_amount" INTEGER,
  ADD COLUMN "deposit_due_by" TIMESTAMPTZ(3),
  ADD COLUMN "deposit_latest" TIMESTAMPTZ(3),
  ADD COLUMN "deposit_proof_at" TIMESTAMPTZ(3),
  ADD COLUMN "deposit_paid_at" TIMESTAMPTZ(3);

ALTER TABLE "booking"."bookings"
  ADD CONSTRAINT "bookings_deposit_check" CHECK (
    ("deposit_amount" IS NULL AND "deposit_due_by" IS NULL AND "deposit_latest" IS NULL AND "deposit_proof_at" IS NULL AND "deposit_paid_at" IS NULL)
    OR ("deposit_amount" > 0 AND "deposit_due_by" IS NOT NULL AND "deposit_latest" IS NOT NULL AND "type" = 'quote')
  );

-- A quote's days are held one hold per day (12.3): many active holds per booking, one per start.
DROP INDEX "scheduling"."slot_holds_booking_active_key";
CREATE UNIQUE INDEX "slot_holds_booking_active_key" ON "scheduling"."slot_holds"("booking_id", "start_at") WHERE "released_at" IS NULL;
