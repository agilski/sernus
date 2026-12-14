-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "tracking";

-- CreateTable
CREATE TABLE "tracking"."sessions" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "operator_member_id" UUID NOT NULL,
    "operator_user_id" UUID NOT NULL,
    "dest_lat" DOUBLE PRECISION NOT NULL,
    "dest_lng" DOUBLE PRECISION NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "ended_as" TEXT,
    "last_point_at" TIMESTAMPTZ(3),
    "last_received_at" TIMESTAMPTZ(3),
    "travelled_meters" INTEGER,
    "point_count" INTEGER,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tracking"."points" (
    "session_id" UUID NOT NULL,
    "client_point_id" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracy" DOUBLE PRECISION,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "points_pkey" PRIMARY KEY ("session_id","client_point_id")
);

-- CreateIndex
CREATE INDEX "sessions_booking_id_started_at_idx" ON "tracking"."sessions"("booking_id", "started_at" DESC);

-- CreateIndex
CREATE INDEX "points_session_id_recorded_at_idx" ON "tracking"."points"("session_id", "recorded_at");

-- CreateIndex
CREATE INDEX "points_recorded_at_idx" ON "tracking"."points"("recorded_at");

-- AddForeignKey
ALTER TABLE "tracking"."points" ADD CONSTRAINT "points_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "tracking"."sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One open trip per booking (added by hand).
CREATE UNIQUE INDEX "tracking_sessions_one_open_key" ON "tracking"."sessions"("booking_id") WHERE "ended_at" IS NULL;

-- A trip ends with the status the booking moved to (added by hand).
ALTER TABLE "tracking"."sessions" ADD CONSTRAINT "sessions_ended_check" CHECK (("ended_at" IS NULL) = ("ended_as" IS NULL));
