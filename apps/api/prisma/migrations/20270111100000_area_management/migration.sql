-- AlterTable
ALTER TABLE "catalog"."areas" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- S01 names the version it saw on every area change (13.3).
ALTER TABLE "catalog"."areas" ADD CONSTRAINT "areas_version_check" CHECK ("version" >= 0);

-- A live area needs its boundary: bookings check a customer's address against it.
ALTER TABLE "catalog"."areas" ADD CONSTRAINT "areas_live_boundary_check" CHECK ("status" <> 'live' OR "boundary" IS NOT NULL);
