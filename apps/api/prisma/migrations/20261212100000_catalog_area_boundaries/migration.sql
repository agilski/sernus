-- City boundaries (WGS 84) for the city of a map point: a saved address's city decides whether a
-- provider serves it (out of area: Book now blocked). Null until a boundary is loaded.
ALTER TABLE "catalog"."areas" ADD COLUMN "boundary" geometry(MultiPolygon, 4326);

-- Point-in-city lookups use this index.
CREATE INDEX "areas_boundary_idx" ON "catalog"."areas" USING GIST ("boundary");
