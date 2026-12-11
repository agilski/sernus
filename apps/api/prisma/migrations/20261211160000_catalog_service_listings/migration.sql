-- CreateEnum
CREATE TYPE "catalog"."ListingStatus" AS ENUM ('active', 'paused');

-- CreateEnum
CREATE TYPE "catalog"."ListingDurationKind" AS ENUM ('hours', 'full_day');

-- CreateTable
CREATE TABLE "catalog"."service_listings" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "service_type" "catalog"."ServiceType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "price" INTEGER,
    "price_from" INTEGER,
    "duration_kind" "catalog"."ListingDurationKind" NOT NULL,
    "duration_hours" SMALLINT,
    "max_quantity" SMALLINT,
    "minimum_notice_days" SMALLINT,
    "deposit_percent" SMALLINT,
    "refund_terms" TEXT,
    "status" "catalog"."ListingStatus" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "service_listings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "service_listings_org_id_idx" ON "catalog"."service_listings"("org_id");


-- ─── Added by hand (Prisma doesn't model these) ─────────────────────────────

-- Each type has its own fields; prices are whole Rupiah within what the API accepts.
ALTER TABLE "catalog"."service_listings" ADD CONSTRAINT "service_listings_fields_check" CHECK (
  (
    "service_type" = 'standard'
    AND "price" BETWEEN 1 AND 1000000000
    AND "max_quantity" BETWEEN 1 AND 50
    AND "price_from" IS NULL AND "minimum_notice_days" IS NULL AND "deposit_percent" IS NULL AND "refund_terms" IS NULL
  )
  OR (
    "service_type" = 'quote'
    AND "price" IS NULL AND "max_quantity" IS NULL
    AND ("price_from" IS NULL OR "price_from" BETWEEN 1 AND 1000000000)
    AND "minimum_notice_days" BETWEEN 0 AND 90
    AND (("deposit_percent" IS NULL AND "refund_terms" IS NULL) OR ("deposit_percent" BETWEEN 10 AND 50 AND "refund_terms" IS NOT NULL))
  )
);
ALTER TABLE "catalog"."service_listings" ADD CONSTRAINT "service_listings_duration_check" CHECK (
  ("duration_kind" = 'hours' AND "duration_hours" BETWEEN 1 AND 12) OR ("duration_kind" = 'full_day' AND "duration_hours" IS NULL)
);
