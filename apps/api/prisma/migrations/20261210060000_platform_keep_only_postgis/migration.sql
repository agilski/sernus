-- Keep only the PostGIS core. The postgis/postgis image installs four extensions into a new
-- database (postgis, postgis_topology, fuzzystrmatch, postgis_tiger_geocoder); Sernus uses only
-- postgis (distances, service areas). The TIGER geocoder covers US addresses only and topology
-- isn't used, so drop them and the schemas they leave behind (all empty).
-- The geocoder depends on fuzzystrmatch, so it goes first.
DROP EXTENSION IF EXISTS postgis_tiger_geocoder CASCADE;
DROP EXTENSION IF EXISTS postgis_topology CASCADE;
DROP EXTENSION IF EXISTS fuzzystrmatch;
DROP SCHEMA IF EXISTS tiger_data CASCADE;
DROP SCHEMA IF EXISTS tiger CASCADE;
DROP SCHEMA IF EXISTS topology CASCADE;

-- Don't rely on the image for the one extension we do use.
CREATE EXTENSION IF NOT EXISTS postgis;
