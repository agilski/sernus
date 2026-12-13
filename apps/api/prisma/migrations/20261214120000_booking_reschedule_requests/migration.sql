-- 6.6: reschedule requests. A Booked booking keeps its time until a request is accepted.
CREATE TABLE "booking"."reschedule_requests" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "all_day" BOOLEAN NOT NULL,
    "status" TEXT NOT NULL,
    "requested_by" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ(3) NOT NULL,
    "answer_by" TIMESTAMPTZ(3) NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "reason" TEXT,

    CONSTRAINT "reschedule_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reschedule_requests_status_check" CHECK ("status" IN ('pending', 'accepted', 'declined', 'withdrawn', 'expired', 'cancelled'))
);

CREATE INDEX "reschedule_requests_booking_id_requested_at_idx" ON "booking"."reschedule_requests"("booking_id", "requested_at");
CREATE INDEX "reschedule_requests_status_answer_by_idx" ON "booking"."reschedule_requests"("status", "answer_by");

-- One request waits for an answer at a time.
CREATE UNIQUE INDEX "reschedule_requests_one_pending_key" ON "booking"."reschedule_requests"("booking_id") WHERE "status" = 'pending';

ALTER TABLE "booking"."reschedule_requests" ADD CONSTRAINT "reschedule_requests_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"."bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
