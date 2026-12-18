-- AlterTable
ALTER TABLE "booking"."bookings" ALTER COLUMN "listing_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "booking"."quote_briefs" (
    "booking_id" UUID NOT NULL,
    "custom" BOOLEAN NOT NULL,
    "project_name" TEXT,
    "start_date" DATE NOT NULL,
    "days" SMALLINT NOT NULL,
    "budget_min" INTEGER,
    "budget_max" INTEGER,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "file_ids" UUID[] DEFAULT ARRAY[]::UUID[],

    CONSTRAINT "quote_briefs_pkey" PRIMARY KEY ("booking_id")
);

-- AddForeignKey
ALTER TABLE "booking"."quote_briefs" ADD CONSTRAINT "quote_briefs_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"."bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

