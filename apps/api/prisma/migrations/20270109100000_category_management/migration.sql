-- AlterTable
ALTER TABLE "booking"."bookings" ADD COLUMN     "photos_required" BOOLEAN;

-- AlterTable
ALTER TABLE "booking"."quote_briefs" ADD COLUMN     "questions" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "catalog"."categories" ADD COLUMN     "hidden" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 0;

-- Hand-written (13.3, decided 2026-12-24).

-- Briefs sent before this change get today's wording of their category's questions, once
-- (a one-time data step across schemas; the code never reads another module's tables).
UPDATE "booking"."quote_briefs" qb
SET "questions" = COALESCE((
  SELECT jsonb_agg(jsonb_build_object('key', e.f->>'key', 'type', e.f->>'type', 'label', e.f->'label') ORDER BY e.ord)
  FROM "providers"."provider_orgs" o
  JOIN "catalog"."categories" c ON c."id" = o."category_id"
  CROSS JOIN LATERAL jsonb_array_elements(c."brief_fields") WITH ORDINALITY AS e(f, ord)
  WHERE o."id" = b."org_id"
), '[]'::jsonb)
FROM "booking"."bookings" b
WHERE b."id" = qb."booking_id";

ALTER TABLE "booking"."quote_briefs"
  ADD CONSTRAINT "quote_briefs_questions_check" CHECK (jsonb_typeof("questions") = 'array');

ALTER TABLE "catalog"."categories"
  ADD CONSTRAINT "categories_version_check" CHECK ("version" >= 0),
  -- Other always stays shown (businesses whose category isn't listed yet go there).
  ADD CONSTRAINT "categories_other_shown_check" CHECK ("slug" <> 'other' OR NOT "hidden");
