-- AlterTable: the profile's Specialties chips (owner decided 2027-02-13).
ALTER TABLE "providers"."provider_orgs" ADD COLUMN "specialties" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- No cover photo any more (owner decided 2027-02-13): a business's cover becomes the first gallery
-- photo, so no photo is lost. The 'cover' kind stays in the enum but is no longer written.
UPDATE "providers"."provider_photos" SET "position" = "position" + 1
WHERE "kind" = 'gallery' AND "org_id" IN (SELECT "org_id" FROM "providers"."provider_photos" WHERE "kind" = 'cover');
UPDATE "providers"."provider_photos" SET "kind" = 'gallery', "position" = 0 WHERE "kind" = 'cover';
DROP INDEX "providers"."provider_photos_one_cover_key";

-- CreateIndex: the profile's On-time rate counts a business's trips.
CREATE INDEX "sessions_org_id_idx" ON "tracking"."sessions"("org_id");
