-- Roadmap 6.4: operator assignment (dispatch), assigned slot holds, job lines in the member activity log.
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "dispatch";

-- CreateEnum
CREATE TYPE "dispatch"."assignment_kind" AS ENUM ('operator', 'pic');

-- CreateEnum
CREATE TYPE "dispatch"."assignment_end_reason" AS ENUM ('reassigned', 'member_removed', 'booking_ended');

-- AlterEnum


ALTER TYPE "providers"."member_activity_kind" ADD VALUE 'job_assigned';
ALTER TYPE "providers"."member_activity_kind" ADD VALUE 'job_unassigned';

-- AlterTable
ALTER TABLE "providers"."member_activity" ADD COLUMN     "booking_id" UUID;

-- AlterTable
ALTER TABLE "scheduling"."slot_holds" ADD COLUMN     "member_id" UUID;

-- CreateTable
CREATE TABLE "dispatch"."assignments" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "kind" "dispatch"."assignment_kind" NOT NULL,
    "assigned_by" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "end_reason" "dispatch"."assignment_end_reason",

    CONSTRAINT "assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "assignments_booking_id_idx" ON "dispatch"."assignments"("booking_id");

-- CreateIndex
CREATE INDEX "assignments_org_id_member_id_idx" ON "dispatch"."assignments"("org_id", "member_id");

-- CreateIndex
CREATE INDEX "slot_holds_org_id_member_id_idx" ON "scheduling"."slot_holds"("org_id", "member_id");


-- One active assignment of each kind per booking (one operator; one PIC per quote job).
CREATE UNIQUE INDEX "assignments_one_active_key" ON "dispatch"."assignments"("booking_id", "kind") WHERE "ended_at" IS NULL;

-- An ended assignment says why.
ALTER TABLE "dispatch"."assignments" ADD CONSTRAINT "assignments_end_reason_check" CHECK (("ended_at" IS NULL) = ("end_reason" IS NULL));
