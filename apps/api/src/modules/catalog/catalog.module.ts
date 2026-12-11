import { Module } from '@nestjs/common';
import { CatalogLookup } from './application/catalog-lookup.js';
import { ListAreasUseCase, ListCategoriesUseCase } from './application/list-catalog.use-case.js';
import { AREA_REPOSITORY, CATEGORY_REPOSITORY } from './application/ports/catalog.repository.js';
import { PrismaAreaRepository, PrismaCategoryRepository } from './infrastructure/prisma-catalog.repository.js';
import { CatalogController } from './presentation/catalog.controller.js';

/**
 * Catalog bounded context.
 * Owns: categories and their rules (work word, doer title, evidence photos, brief field, duration
 *   preset, service types; the launch four seeded by migration), areas (cities: live, coming soon,
 *   hidden), the `other` category; later service listings with prices, pause and delete.
 * Publishes: ListingChanged (later).
 * Exports: CatalogLookup (a category by id; which areas providers may serve).
 * Postgres schema: catalog.* (no other module reads these tables).
 */
@Module({
  controllers: [CatalogController],
  providers: [
    ListCategoriesUseCase,
    CatalogLookup,
    ListAreasUseCase,
    { provide: CATEGORY_REPOSITORY, useClass: PrismaCategoryRepository },
    { provide: AREA_REPOSITORY, useClass: PrismaAreaRepository },
  ],
  exports: [CatalogLookup],
})
export class CatalogModule {}
