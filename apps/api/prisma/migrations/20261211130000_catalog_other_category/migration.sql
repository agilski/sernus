-- "Other": providers whose category isn't listed yet pick it and type a suggestion that Sernus
-- checks (decided 2026-12-11). AC's rules, no brief questions; always sorted last.
INSERT INTO "catalog"."categories"
  ("id", "slug", "name", "work_word", "doer_title", "evidence_photos_required", "brief_fields", "duration_preset", "service_types", "sort_order", "created_at")
VALUES
  ('01a263b5-cf9b-735f-8a92-861692ae0b16', 'other', '{"en": "Other"}', 'job', 'technician', true, '[]', 'hours', '{standard,quote}', 1000, '2026-12-11T00:00:00Z');
