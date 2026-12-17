-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "notifications";

-- CreateTable
CREATE TABLE "notifications"."notifications" (
    "id" UUID NOT NULL,
    "recipient_key" TEXT NOT NULL,
    "org_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "tone" TEXT NOT NULL,
    "link_type" TEXT NOT NULL,
    "link_id" UUID NOT NULL,
    "facts" JSONB NOT NULL,
    "key" TEXT,
    "actor_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "resolved_at" TIMESTAMPTZ(3),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications"."notification_reads" (
    "notification_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_reads_pkey" PRIMARY KEY ("notification_id","user_id")
);

-- CreateTable
CREATE TABLE "notifications"."notification_deliveries" (
    "dedupe_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("dedupe_key")
);

-- CreateTable
CREATE TABLE "notifications"."resolved_keys" (
    "key" TEXT NOT NULL,
    "resolved_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "resolved_keys_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "notifications"."tab_visits" (
    "user_id" UUID NOT NULL,
    "tab" TEXT NOT NULL,
    "seen_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tab_visits_pkey" PRIMARY KEY ("user_id","tab")
);

-- CreateTable
CREATE TABLE "notifications"."preferences" (
    "user_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,

    CONSTRAINT "preferences_pkey" PRIMARY KEY ("user_id","channel")
);

-- CreateIndex
CREATE INDEX "notifications_recipient_key_kind_created_at_id_idx" ON "notifications"."notifications"("recipient_key", "kind", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "notifications_key_idx" ON "notifications"."notifications"("key");

-- CreateIndex
CREATE INDEX "notifications_created_at_idx" ON "notifications"."notifications"("created_at");

-- CreateIndex
CREATE INDEX "notification_reads_user_id_idx" ON "notifications"."notification_reads"("user_id");

-- CreateIndex
CREATE INDEX "notification_deliveries_created_at_idx" ON "notifications"."notification_deliveries"("created_at");

-- CreateIndex
CREATE INDEX "resolved_keys_resolved_at_idx" ON "notifications"."resolved_keys"("resolved_at");

-- AddForeignKey
ALTER TABLE "notifications"."notification_reads" ADD CONSTRAINT "notification_reads_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"."notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One open line per key and recipient: an open Needs action item, or a conversation's chat line (added by hand)
CREATE UNIQUE INDEX "notifications_open_key" ON "notifications"."notifications"("recipient_key", "key") WHERE "resolved_at" IS NULL AND "key" IS NOT NULL;

-- Known values only (added by hand)
ALTER TABLE "notifications"."notifications" ADD CONSTRAINT "notifications_kind_check" CHECK ("kind" IN ('update', 'action'));
ALTER TABLE "notifications"."notifications" ADD CONSTRAINT "notifications_tone_check" CHECK ("tone" IN ('info', 'action', 'problem', 'done'));
ALTER TABLE "notifications"."notifications" ADD CONSTRAINT "notifications_category_check" CHECK ("category" IN ('booking', 'quote', 'payment', 'job', 'photos', 'chat', 'review', 'team'));
ALTER TABLE "notifications"."notifications" ADD CONSTRAINT "notifications_recipient_check" CHECK ("recipient_key" ~ '^[um]:[0-9a-f-]{36}$');
-- Only Needs action items are resolved
ALTER TABLE "notifications"."notifications" ADD CONSTRAINT "notifications_resolved_check" CHECK ("resolved_at" IS NULL OR "kind" = 'action');
ALTER TABLE "notifications"."preferences" ADD CONSTRAINT "preferences_channel_check" CHECK ("channel" IN ('bookings_quotes', 'payments', 'chat', 'team', 'news'));
