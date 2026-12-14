-- 8.3 security review: the "Customer not there" photo goes with its history row, so both booking details can show it.
ALTER TABLE "booking"."booking_status_history" ADD COLUMN "media_id" UUID;
