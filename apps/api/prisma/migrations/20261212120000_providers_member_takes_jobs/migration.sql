-- 5.1 Takes jobs: whether customers can book the Owner's or an Admin's time (Operators always take jobs).
ALTER TABLE "providers"."provider_members" ADD COLUMN "takes_jobs" BOOLEAN NOT NULL DEFAULT false;

-- The Owner starts with it on, so a one-person business is bookable.
UPDATE "providers"."provider_members" SET "takes_jobs" = true WHERE "role" = 'owner';
