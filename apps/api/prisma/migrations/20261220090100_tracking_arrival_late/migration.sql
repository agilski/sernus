-- 8.3: when the operator arrived (first point within 100 m of the pin) and Running late.
ALTER TABLE "tracking"."sessions" ADD COLUMN "starts_at" TIMESTAMPTZ(3);
ALTER TABLE "tracking"."sessions" ADD COLUMN "arrived_at" TIMESTAMPTZ(3);
ALTER TABLE "tracking"."sessions" ADD COLUMN "late_at" TIMESTAMPTZ(3);
ALTER TABLE "tracking"."sessions" ADD COLUMN "late_notified_at" TIMESTAMPTZ(3);
-- Trips from before 8.3: the start is unknown here, so their own start stands in; they are never flagged late.
UPDATE "tracking"."sessions" SET "starts_at" = "started_at", "late_at" = "started_at" + interval '30 minutes', "late_notified_at" = "started_at";
ALTER TABLE "tracking"."sessions" ALTER COLUMN "starts_at" SET NOT NULL;
ALTER TABLE "tracking"."sessions" ALTER COLUMN "late_at" SET NOT NULL;
-- The Running late sweep: open trips not flagged yet, by late time.
CREATE INDEX "tracking_sessions_due_late_idx" ON "tracking"."sessions" ("late_at") WHERE "ended_at" IS NULL AND "late_notified_at" IS NULL;
