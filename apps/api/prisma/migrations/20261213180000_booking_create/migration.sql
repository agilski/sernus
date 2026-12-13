-- 6.2 Book Now: the job's address, notes and photo; one ongoing service per customer and provider; booking photos.
-- AlterTable
ALTER TABLE "booking"."bookings" ADD COLUMN     "address_details" TEXT,
ADD COLUMN     "address_lat" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "address_lng" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "address_text" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "photo_media_id" UUID;

-- The defaults only fill rows made before 6.2 (none outside tests); new bookings always give an address.
ALTER TABLE "booking"."bookings" ALTER COLUMN "address_lat" DROP DEFAULT, ALTER COLUMN "address_lng" DROP DEFAULT, ALTER COLUMN "address_text" DROP DEFAULT;

-- AlterEnum
ALTER TYPE "media"."MediaPurpose" ADD VALUE 'booking_photo';


-- One ongoing service per customer and provider: a booking from Pending to Finished, or a quote
-- from Requested until it is completed, cancelled or expired.
CREATE UNIQUE INDEX "bookings_one_ongoing_key" ON "booking"."bookings"("customer_id", "org_id")
  WHERE "status" IN ('quote_requested', 'quote_sent', 'deposit_due', 'pending', 'booked', 'on_the_way', 'on_progress', 'finished');
ALTER TABLE "booking"."bookings" ADD CONSTRAINT "bookings_address_check" CHECK ("address_lat" BETWEEN -90 AND 90 AND "address_lng" BETWEEN -180 AND 180);
