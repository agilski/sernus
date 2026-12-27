-- CreateTable
CREATE TABLE "booking"."booking_services" (
    "booking_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "listing_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" INTEGER NOT NULL,
    "hours" SMALLINT,

    CONSTRAINT "booking_services_pkey" PRIMARY KEY ("booking_id","position")
);

-- CreateIndex
CREATE INDEX "booking_services_listing_id_idx" ON "booking"."booking_services"("listing_id");

-- AddForeignKey
ALTER TABLE "booking"."booking_services" ADD CONSTRAINT "booking_services_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"."bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: every Book Now booking made before 15.3 had one service, kept on the booking itself.
-- Its hours per unit are the booked span over the quantity; a full-day booking has none.
INSERT INTO "booking"."booking_services" ("booking_id", "position", "listing_id", "title", "quantity", "unit_price", "hours")
SELECT b."id", 0, b."listing_id", b."service_title", b."quantity", b."unit_price",
       CASE WHEN b."all_day" THEN NULL
            ELSE GREATEST(1, ROUND(EXTRACT(EPOCH FROM (b."ends_at" - b."scheduled_at")) / 3600.0 / b."quantity"))::SMALLINT END
FROM "booking"."bookings" b
WHERE b."type" = 'standard' AND b."listing_id" IS NOT NULL;
