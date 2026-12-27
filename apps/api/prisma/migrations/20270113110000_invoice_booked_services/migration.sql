-- 15.3: an invoice keeps every booked service (a Book Now booking holds 1–5), not one.
ALTER TABLE "billing"."invoices" ADD COLUMN "booked_services" JSONB NOT NULL DEFAULT '[]';

-- Backfill: invoices drafted since 11.2 kept their one booked service in listing_id and service_title.
UPDATE "billing"."invoices"
SET "booked_services" = jsonb_build_array(jsonb_build_object('listingId', "listing_id", 'title', "service_title"))
WHERE "listing_id" IS NOT NULL AND "service_title" IS NOT NULL;

ALTER TABLE "billing"."invoices" DROP COLUMN "listing_id",
DROP COLUMN "service_title";
