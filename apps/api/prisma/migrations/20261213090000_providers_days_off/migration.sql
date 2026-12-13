-- 5.3 Days off: requests for whole days, decided as a whole, and the activity lines they write.
-- CreateEnum
CREATE TYPE "providers"."day_off_status" AS ENUM ('pending', 'approved', 'declined', 'withdrawn');

-- AlterEnum


ALTER TYPE "providers"."member_activity_kind" ADD VALUE 'days_off_set';
ALTER TYPE "providers"."member_activity_kind" ADD VALUE 'days_off_cancelled';

-- AlterTable
ALTER TABLE "providers"."member_activity" ADD COLUMN     "dates" DATE[];

-- CreateTable
CREATE TABLE "providers"."day_off_requests" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "status" "providers"."day_off_status" NOT NULL,
    "requested_by" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ(3) NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "day_off_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "providers"."day_off_dates" (
    "request_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by" UUID,

    CONSTRAINT "day_off_dates_pkey" PRIMARY KEY ("request_id","date")
);

-- CreateIndex
CREATE INDEX "day_off_requests_org_id_status_requested_at_idx" ON "providers"."day_off_requests"("org_id", "status", "requested_at");

-- CreateIndex
CREATE INDEX "day_off_requests_org_id_member_id_idx" ON "providers"."day_off_requests"("org_id", "member_id");

-- CreateIndex
CREATE INDEX "day_off_dates_org_id_date_idx" ON "providers"."day_off_dates"("org_id", "date");

-- AddForeignKey
ALTER TABLE "providers"."day_off_requests" ADD CONSTRAINT "day_off_requests_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "providers"."provider_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "providers"."day_off_dates" ADD CONSTRAINT "day_off_dates_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "providers"."day_off_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A member holds a date off in one request at most: cancelled, declined and withdrawn dates free it.
CREATE UNIQUE INDEX "day_off_dates_member_date_held_key" ON "providers"."day_off_dates"("member_id", "date") WHERE "cancelled_at" IS NULL;
