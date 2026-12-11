-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "catalog";

-- CreateEnum
CREATE TYPE "catalog"."WorkWord" AS ENUM ('job', 'session', 'event');

-- CreateEnum
CREATE TYPE "catalog"."DoerTitle" AS ENUM ('technician', 'therapist', 'person_in_charge');

-- CreateEnum
CREATE TYPE "catalog"."DurationPreset" AS ENUM ('hours', 'full_day');

-- CreateEnum
CREATE TYPE "catalog"."ServiceType" AS ENUM ('standard', 'quote');

-- CreateEnum
CREATE TYPE "catalog"."AreaStatus" AS ENUM ('live', 'coming_soon');

-- CreateTable
CREATE TABLE "catalog"."categories" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "work_word" "catalog"."WorkWord" NOT NULL,
    "doer_title" "catalog"."DoerTitle" NOT NULL,
    "evidence_photos_required" BOOLEAN NOT NULL,
    "brief_fields" JSONB NOT NULL DEFAULT '[]',
    "duration_preset" "catalog"."DurationPreset" NOT NULL,
    "service_types" "catalog"."ServiceType"[],
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."areas" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "status" "catalog"."AreaStatus" NOT NULL,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "areas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "catalog"."categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "areas_slug_key" ON "catalog"."areas"("slug");


-- A category allows at least one service type, and its brief fields are a list (not modelled in Prisma).
ALTER TABLE "catalog"."categories"
  ADD CONSTRAINT "categories_service_types_check" CHECK ("service_types" IS NOT NULL AND cardinality("service_types") >= 1),
  ADD CONSTRAINT "categories_brief_fields_check" CHECK (jsonb_typeof("brief_fields") = 'array');

-- Launch categories (product.md → Category rules) and areas. Fixed ids, so every environment matches.
INSERT INTO "catalog"."categories"
  ("id", "slug", "name", "work_word", "doer_title", "evidence_photos_required", "brief_fields", "duration_preset", "service_types", "sort_order", "created_at")
VALUES
  ('01a262e8-b26d-7523-acee-4e08b1b6ad58', 'ac', '{"en": "AC"}', 'job', 'technician', true, '[{"key": "units", "type": "number", "label": {"en": "Number of units"}, "required": true, "min": 1}]', 'hours', '{standard,quote}', 1, '2026-12-11T00:00:00Z'),
  ('01a262e8-b26e-7254-9d2d-2327c4d2a268', 'stove', '{"en": "Stove"}', 'job', 'technician', true, '[{"key": "units", "type": "number", "label": {"en": "Number of units"}, "required": true, "min": 1}]', 'hours', '{standard,quote}', 2, '2026-12-11T00:00:00Z'),
  ('01a262e8-b26e-7254-9d2d-25ff5103014a', 'massage', '{"en": "Massage"}', 'session', 'therapist', false, '[]', 'hours', '{standard,quote}', 3, '2026-12-11T00:00:00Z'),
  ('01a262e8-b26e-7254-9d2d-29fcc6d3d6b4', 'event_organizer', '{"en": "Event Organizer"}', 'event', 'person_in_charge', true, '[{"key": "guest_count", "type": "number", "label": {"en": "Guest count"}, "required": true, "min": 1}]', 'full_day', '{standard,quote}', 4, '2026-12-11T00:00:00Z');

INSERT INTO "catalog"."areas" ("id", "slug", "name", "status", "hidden", "sort_order", "created_at")
VALUES
  ('01a262e8-b26e-7254-9d2d-2daa05c8d20c', 'bekasi', '{"en": "Bekasi"}', 'live', false, 1, '2026-12-11T00:00:00Z'),
  ('01a262e8-b26e-7254-9d2d-3186c2d4e91b', 'jakarta', '{"en": "Jakarta"}', 'coming_soon', false, 2, '2026-12-11T00:00:00Z'),
  ('01a262e8-b26e-7254-9d2d-36455ee89454', 'bogor', '{"en": "Bogor"}', 'coming_soon', false, 3, '2026-12-11T00:00:00Z'),
  ('01a262e8-b26e-7254-9d2d-381263e8fc28', 'depok', '{"en": "Depok"}', 'coming_soon', false, 4, '2026-12-11T00:00:00Z'),
  ('01a262e8-b26e-7254-9d2d-3e8e2b33c817', 'tangerang', '{"en": "Tangerang"}', 'coming_soon', false, 5, '2026-12-11T00:00:00Z');
