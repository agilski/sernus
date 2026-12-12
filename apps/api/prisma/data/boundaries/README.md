# City boundaries

Used to find the city of a map point (a customer's saved address), so the API can tell whether a provider serves it (out of area: Book now blocked). Each file is loaded into `catalog.areas.boundary` by a migration.

| File | Area | Source unit |
| --- | --- | --- |
| `kota-bekasi.geojson` | `bekasi` | Kota Bekasi (ADM2, P-code `IDN.012.023`, BPS code 3275), Jawa Barat |

Only Kota Bekasi is loaded for now (decided 2026-12-11); Kabupaten Bekasi is not part of the `bekasi` area.

## Source and licence

- Administrative boundaries: BPS (Statistics Indonesia), via OCHA HDX, CC BY 3.0 IGO. Changed: simplified, see below.
- Dataset: "Indonesia - Subnational Administrative Boundaries" (`cod-ab-idn`), https://data.humdata.org/dataset/cod-ab-idn
- File used: `idn_admin_boundaries.geojson.zip` (updated on HDX 2026-12-08; SHA-256 `97c4e92f7a73c241ac4bb8581b0cf5082ab50b7a905b454bb8c85b50c332dea5`), layer `idn_admin2.geojson`, boundaries valid from 2020-04-01.
- Licence: Creative Commons Attribution 3.0 IGO (https://creativecommons.org/licenses/by/3.0/igo/). Give the credit line above wherever the data is shown or shipped (for example an app's About or licences screen if boundaries are ever drawn on a map).

## How the file was made

1. Took the `Kota Bekasi` feature from `idn_admin2.geojson` (4,735 points, 214.09 km²).
2. In PostGIS: `ST_Multi(ST_SimplifyPreserveTopology(geom, 0.0001))`, written with `ST_AsGeoJSON(geom, 6)`. Result: 1,133 points, still valid, 214.08 km²; no point of the outline moved more than 11 m (Hausdorff distance in UTM 48S). The lookup allows about 200 m, so this doesn't change any answer that matters.

To add a city: take its ADM2 feature the same way, add a file here and a migration that sets its area's `boundary`.
