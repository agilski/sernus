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
import { AREA_REPOSITORY, AREA_WRITER, CATEGORY_REPOSITORY, CATEGORY_WRITER } from './application/ports/catalog.repository.js';
import { LISTING_REPOSITORY } from './application/ports/listing.repository.js';
import { ListingOwners } from './application/ports/listing-owners.js';
import { PrismaAreaRepository, PrismaCategoryRepository } from './infrastructure/prisma-catalog.repository.js';
import { PrismaListingRepository } from './infrastructure/prisma-listing.repository.js';
import { CatalogController } from './presentation/catalog.controller.js';
import { AdminCategoriesController } from './presentation/admin-categories.controller.js';
import { AdminCategoriesUseCase } from './application/admin-categories.js';
import { AdminAreasController } from './presentation/admin-areas.controller.js';
import { AdminAreasUseCase } from './application/admin-areas.js';
import { CatalogUsers } from './application/ports/catalog-users.js';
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
 *   /provider/warranties (its warranties); /admin/categories (13.3: add, edit rules and brief
 *   questions, hide, delete an unused hidden one, reorder) and /admin/areas (13.3: rename, reorder,
 *   hide and show, go live once the boundary is loaded); each change in the admin log.
 * Publishes: ListingChanged (outbox) on every service change.
 * Exports: CatalogLookup (a category by id; which areas providers may serve; whether a business
 *   has services), WarrantiesUseCase (the profile's warranties; billing copies a service's
 *   warranties onto the invoice when it is sent), ListingOwners (the providers module tells
 *   it each business's category and whether it can change) and CatalogUsers (the providers
 *   module tells it how many businesses each category has and each area serves).
 * Postgres schema: catalog.* (no other module reads these tables).
 */
@Module({
  controllers: [CatalogController, ServicesController, WarrantiesController, AdminCategoriesController, AdminAreasController],
  providers: [
    { provide: CLOCK, useValue: systemClock },
    ListCategoriesUseCase,
    ListAreasUseCase,
    CatalogLookup,
    ListingOwners,
    CatalogUsers,
    AdminCategoriesUseCase,
    AdminAreasUseCase,
    ListListingsUseCase,
    CreateListingUseCase,
    UpdateListingUseCase,
    PauseListingUseCase,
    ResumeListingUseCase,
    DeleteListingUseCase,
    WarrantiesUseCase,
    { provide: WARRANTY_REPOSITORY, useClass: PrismaWarrantyRepository },
    PrismaCategoryRepository,
    { provide: CATEGORY_REPOSITORY, useExisting: PrismaCategoryRepository },
    { provide: CATEGORY_WRITER, useExisting: PrismaCategoryRepository },
    PrismaAreaRepository,
    { provide: AREA_REPOSITORY, useExisting: PrismaAreaRepository },
    { provide: AREA_WRITER, useExisting: PrismaAreaRepository },
    { provide: LISTING_REPOSITORY, useClass: PrismaListingRepository },
  ],
  exports: [CatalogLookup, ListingOwners, CatalogUsers, WarrantiesUseCase],
})
export class CatalogModule {}
