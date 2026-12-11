-- CreateEnum
CREATE TYPE "providers"."ProviderPhotoKind" AS ENUM ('cover', 'profile', 'gallery');

-- CreateEnum
CREATE TYPE "providers"."PaymentMethodKind" AS ENUM ('bank', 'qris');

-- AlterTable
ALTER TABLE "providers"."provider_orgs" ADD COLUMN     "address" TEXT,
ADD COLUMN     "approved_at" TIMESTAMPTZ(3),
ADD COLUMN     "details" TEXT,
ADD COLUMN     "lat" DOUBLE PRECISION,
ADD COLUMN     "links" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "lng" DOUBLE PRECISION,
ADD COLUMN     "suggested_category" TEXT,
ADD COLUMN     "time_zone" TEXT NOT NULL DEFAULT 'Asia/Jakarta',
ADD COLUMN     "working_hours_saved_at" TIMESTAMPTZ(3),
ADD COLUMN     "years_experience" INTEGER;

-- CreateTable
CREATE TABLE "providers"."provider_areas" (
    "org_id" UUID NOT NULL,
    "area_id" UUID NOT NULL,

    CONSTRAINT "provider_areas_pkey" PRIMARY KEY ("org_id","area_id")
);

-- CreateTable
CREATE TABLE "providers"."provider_photos" (
    "media_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "kind" "providers"."ProviderPhotoKind" NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "provider_photos_pkey" PRIMARY KEY ("media_id")
);

-- CreateTable
CREATE TABLE "providers"."working_hours" (
    "org_id" UUID NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "opens_minute" SMALLINT NOT NULL,
    "closes_minute" SMALLINT NOT NULL,

    CONSTRAINT "working_hours_pkey" PRIMARY KEY ("org_id","weekday")
);

-- CreateTable
CREATE TABLE "providers"."closed_dates" (
    "org_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "reason" TEXT,

    CONSTRAINT "closed_dates_pkey" PRIMARY KEY ("org_id","date")
);

-- CreateTable
CREATE TABLE "providers"."payment_methods" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "kind" "providers"."PaymentMethodKind" NOT NULL,
    "bank" TEXT,
    "account_number" TEXT,
    "account_holder" TEXT,
    "qris_media_id" UUID,
    "is_main" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payment_methods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "providers"."owner_ids" (
    "org_id" UUID NOT NULL,
    "ktp_media_id" UUID NOT NULL,
    "uploaded_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "owner_ids_pkey" PRIMARY KEY ("org_id")
);

-- CreateIndex
CREATE INDEX "provider_areas_area_id_idx" ON "providers"."provider_areas"("area_id");

-- CreateIndex
CREATE INDEX "provider_photos_org_id_idx" ON "providers"."provider_photos"("org_id");

-- CreateIndex
CREATE INDEX "payment_methods_org_id_idx" ON "providers"."payment_methods"("org_id");

-- AddForeignKey
ALTER TABLE "providers"."provider_areas" ADD CONSTRAINT "provider_areas_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "providers"."provider_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "providers"."provider_photos" ADD CONSTRAINT "provider_photos_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "providers"."provider_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "providers"."working_hours" ADD CONSTRAINT "working_hours_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "providers"."provider_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "providers"."closed_dates" ADD CONSTRAINT "closed_dates_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "providers"."provider_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "providers"."payment_methods" ADD CONSTRAINT "payment_methods_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "providers"."provider_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "providers"."owner_ids" ADD CONSTRAINT "owner_ids_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "providers"."provider_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─── Added by hand (Prisma doesn't model these) ─────────────────────────────

-- One cover and one profile photo per business.
CREATE UNIQUE INDEX "provider_photos_one_cover_key" ON "providers"."provider_photos"("org_id") WHERE "kind" = 'cover';
CREATE UNIQUE INDEX "provider_photos_one_profile_key" ON "providers"."provider_photos"("org_id") WHERE "kind" = 'profile';

-- Hours: a real weekday, whole or half hours, opening before closing.
ALTER TABLE "providers"."working_hours" ADD CONSTRAINT "working_hours_valid_check" CHECK (
  "weekday" BETWEEN 1 AND 7
  AND "opens_minute" % 30 = 0 AND "closes_minute" % 30 = 0
  AND "opens_minute" >= 0 AND "closes_minute" <= 1410
  AND "opens_minute" < "closes_minute"
);

-- Payment methods: the fields of each kind; one main bank account; one QRIS; each account once.
ALTER TABLE "providers"."payment_methods" ADD CONSTRAINT "payment_methods_fields_check" CHECK (
  ("kind" = 'bank' AND "bank" IS NOT NULL AND "account_number" IS NOT NULL AND "account_holder" IS NOT NULL AND "qris_media_id" IS NULL)
  OR ("kind" = 'qris' AND "qris_media_id" IS NOT NULL AND "bank" IS NULL AND "account_number" IS NULL AND "account_holder" IS NULL AND NOT "is_main")
);
CREATE UNIQUE INDEX "payment_methods_one_main_key" ON "providers"."payment_methods"("org_id") WHERE "is_main";
CREATE UNIQUE INDEX "payment_methods_one_qris_key" ON "providers"."payment_methods"("org_id") WHERE "kind" = 'qris';
CREATE UNIQUE INDEX "payment_methods_account_key" ON "providers"."payment_methods"("org_id", "bank", "account_number") WHERE "kind" = 'bank';

-- Businesses started before this migration get the pre-set hours: Monday to Saturday, 08:00–17:00.
INSERT INTO "providers"."working_hours" ("org_id", "weekday", "opens_minute", "closes_minute")
SELECT o."id", d.weekday, 480, 1020
FROM "providers"."provider_orgs" o CROSS JOIN generate_series(1, 6) AS d(weekday);
