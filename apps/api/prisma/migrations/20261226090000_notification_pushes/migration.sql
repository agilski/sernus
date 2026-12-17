-- CreateTable
CREATE TABLE "notifications"."push_queue" (
    "id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "taken_at" TIMESTAMPTZ(3),

    CONSTRAINT "push_queue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "push_queue_created_at_idx" ON "notifications"."push_queue"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "push_queue_notification_id_event_id_key" ON "notifications"."push_queue"("notification_id", "event_id");

-- AddForeignKey
ALTER TABLE "notifications"."push_queue" ADD CONSTRAINT "push_queue_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"."notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- At most one push waiting per line: a line that keeps changing in quiet hours (chat) pushes once in the morning.
CREATE UNIQUE INDEX "push_queue_waiting" ON "notifications"."push_queue"("notification_id") WHERE "taken_at" IS NULL;
-- The due pushes, for the sender (every minute and after each event).
CREATE INDEX "push_queue_due" ON "notifications"."push_queue"("due_at") WHERE "taken_at" IS NULL;
