-- 6.5: the reason a customer picked when cancelling (the codes on the cancel sheet).
ALTER TABLE "booking"."booking_status_history" ADD COLUMN "reason_code" TEXT;
ALTER TABLE "booking"."booking_status_history" ADD CONSTRAINT "booking_status_history_reason_code_check"
  CHECK ("reason_code" IS NULL OR "reason_code" IN ('changed_plans', 'found_another_provider', 'wrong_details', 'other'));
