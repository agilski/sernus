-- CreateEnum
CREATE TYPE "catalog"."WarrantyLengthUnit" AS ENUM ('days', 'months', 'years');

-- CreateEnum
CREATE TYPE "billing"."InvoiceWarrantyUnit" AS ENUM ('days', 'months', 'years');

-- AlterTable
ALTER TABLE "billing"."invoices" ADD COLUMN     "finished_on" DATE,
ADD COLUMN     "listing_id" UUID,
ADD COLUMN     "service_title" TEXT;

-- CreateTable
CREATE TABLE "catalog"."warranties" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "covered" TEXT NOT NULL,
    "length_value" SMALLINT NOT NULL,
    "length_unit" "catalog"."WarrantyLengthUnit" NOT NULL,
    "version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "warranties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."warranty_services" (
    "warranty_id" UUID NOT NULL,
    "listing_id" UUID NOT NULL,

    CONSTRAINT "warranty_services_pkey" PRIMARY KEY ("warranty_id","listing_id")
);

-- CreateTable
CREATE TABLE "billing"."invoice_warranties" (
    "invoice_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "title" TEXT NOT NULL,
    "covered" TEXT NOT NULL,
    "length_value" SMALLINT NOT NULL,
    "length_unit" "billing"."InvoiceWarrantyUnit" NOT NULL,
    "service_title" TEXT NOT NULL,
    "ends_on" DATE NOT NULL,

    CONSTRAINT "invoice_warranties_pkey" PRIMARY KEY ("invoice_id","position")
);

-- CreateIndex
CREATE INDEX "warranties_org_id_created_at_idx" ON "catalog"."warranties"("org_id", "created_at");

-- CreateIndex
CREATE INDEX "warranty_services_listing_id_idx" ON "catalog"."warranty_services"("listing_id");

-- AddForeignKey
ALTER TABLE "catalog"."warranty_services" ADD CONSTRAINT "warranty_services_warranty_id_fkey" FOREIGN KEY ("warranty_id") REFERENCES "catalog"."warranties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."warranty_services" ADD CONSTRAINT "warranty_services_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "catalog"."service_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."invoice_warranties" ADD CONSTRAINT "invoice_warranties_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "billing"."invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Up to 10 years in any unit (contracts' WarrantyLength).
ALTER TABLE "catalog"."warranties" ADD CONSTRAINT "warranties_length_check" CHECK (
  ("length_unit" = 'days' AND "length_value" BETWEEN 1 AND 3650)
  OR ("length_unit" = 'months' AND "length_value" BETWEEN 1 AND 120)
  OR ("length_unit" = 'years' AND "length_value" BETWEEN 1 AND 10)
);
