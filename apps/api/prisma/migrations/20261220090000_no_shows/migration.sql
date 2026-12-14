-- 8.3: a history row's reason_code also holds the two no-shows.
ALTER TABLE "booking"."booking_status_history" DROP CONSTRAINT "booking_status_history_reason_code_check";
ALTER TABLE "booking"."booking_status_history" ADD CONSTRAINT "booking_status_history_reason_code_check"
  CHECK ("reason_code" IS NULL OR "reason_code" IN ('changed_plans', 'found_another_provider', 'wrong_details', 'other', 'customer_not_there', 'technician_didnt_come'));
