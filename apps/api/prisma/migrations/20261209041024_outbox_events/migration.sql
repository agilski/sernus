-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "platform";

-- CreateTable
CREATE TABLE "platform"."outbox_events" (
    "id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "request_id" TEXT,
    "published_at" TIMESTAMPTZ(3),

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- Added by hand (Prisma can't declare partial indexes): the relay only ever scans unpublished rows,
-- oldest first, so the index stays small however many published rows accumulate.
CREATE INDEX "outbox_events_unpublished_idx" ON "platform"."outbox_events" ("occurred_at", "id") WHERE "published_at" IS NULL;
