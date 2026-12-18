import { Module } from '@nestjs/common';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { CatalogLookup } from './application/catalog-lookup.js';
import { ListAreasUseCase, ListCategoriesUseCase } from './application/list-catalog.use-case.js';
import {
  CreateListingUseCase,
  DeleteListingUseCase,
  ListListingsUseCase,
  PauseListingUseCase,
  ResumeListingUseCase,
  UpdateListingUseCase,
} from './application/listings.use-case.js';
import { AREA_REPOSITORY, CATEGORY_REPOSITORY } from './application/ports/catalog.repository.js';
import { LISTING_REPOSITORY } from './application/ports/listing.repository.js';
import { ListingOwners } from './application/ports/listing-owners.js';
import { PrismaAreaRepository, PrismaCategoryRepository } from './infrastructure/prisma-catalog.repository.js';
import { PrismaListingRepository } from './infrastructure/prisma-listing.repository.js';
import { CatalogController } from './presentation/catalog.controller.js';
import { ServicesController } from './presentation/services.controller.js';
import { WarrantiesController } from './presentation/warranties.controller.js';
import { WarrantiesUseCase } from './application/warranties.js';
import { WARRANTY_REPOSITORY } from './application/ports/warranty.repository.js';
import { PrismaWarrantyRepository } from './infrastructure/prisma-warranty.repository.js';

/**
 * Catalog bounded context.
 * Owns: categories and their rules (work word, doer title, evidence photos, brief fields, duration
 *   preset, service types; the launch four and `other` seeded by migration), areas (cities: live,
 *   coming soon, hidden), service listings (standard or quote, prices, pause and delete; a
 *   business always keeps one), warranties (11.2: at most 20 per business, each covering some of
 *   its services).
 * Routes: GET /categories, GET /areas (public); /provider/services (the business's own services);
 *   /provider/warranties (its warranties).
 * Publishes: ListingChanged (outbox) on every service change.
 * Exports: CatalogLookup (a category by id; which areas providers may serve; whether a business
 *   has services), WarrantiesUseCase (the profile's warranties; billing copies a service's
 *   warranties onto the invoice when it is sent) and ListingOwners (the providers module tells
 *   it each business's category and whether it can change).
 * Postgres schema: catalog.* (no other module reads these tables).
 */
@Module({
  controllers: [CatalogController, ServicesController, WarrantiesController],
  providers: [
    { provide: CLOCK, useValue: systemClock },
    ListCategoriesUseCase,
    ListAreasUseCase,
    CatalogLookup,
    ListingOwners,
    ListListingsUseCase,
    CreateListingUseCase,
    UpdateListingUseCase,
    PauseListingUseCase,
    ResumeListingUseCase,
    DeleteListingUseCase,
    WarrantiesUseCase,
    { provide: WARRANTY_REPOSITORY, useClass: PrismaWarrantyRepository },
    { provide: CATEGORY_REPOSITORY, useClass: PrismaCategoryRepository },
    { provide: AREA_REPOSITORY, useClass: PrismaAreaRepository },
    { provide: LISTING_REPOSITORY, useClass: PrismaListingRepository },
  ],
  exports: [CatalogLookup, ListingOwners, WarrantiesUseCase],
})
export class CatalogModule {}
