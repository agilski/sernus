-- 15.3: a Book Now booking's total adds up all its service lines (booking_services), which a row
-- check can't see, so the booking keeps only non-negative money; each line is checked on its own.
ALTER TABLE "booking"."bookings" DROP CONSTRAINT "bookings_money_check";
ALTER TABLE "booking"."bookings" ADD CONSTRAINT "bookings_money_check" CHECK ("unit_price" >= 0 AND "admin_fee" >= 0 AND "total" >= 0);

ALTER TABLE "booking"."booking_services" ADD CONSTRAINT "booking_services_line_check"
  CHECK ("position" BETWEEN 0 AND 4 AND "quantity" >= 1 AND "unit_price" >= 0 AND ("hours" IS NULL OR "hours" >= 1));
