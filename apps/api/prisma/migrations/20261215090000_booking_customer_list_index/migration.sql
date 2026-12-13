-- 6.7 My Bookings pages a customer's bookings by start, then id.
CREATE INDEX "bookings_customer_id_scheduled_at_id_idx" ON "booking"."bookings"("customer_id", "scheduled_at", "id");
