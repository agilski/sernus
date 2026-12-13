-- 7.1 The updates feed reads status changes in (at, id) order.
CREATE INDEX "booking_status_history_at_id_idx" ON "booking"."booking_status_history"("at", "id");
