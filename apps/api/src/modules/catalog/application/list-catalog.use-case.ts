import { Inject, Injectable } from '@nestjs/common';
import type { Area, Category } from '@sernus/contracts';
import { AREA_REPOSITORY, CATEGORY_REPOSITORY, type AreaRepository, type CategoryRepository } from './ports/catalog.repository.js';

const bySortOrder = (a: { sortOrder: number }, b: { sortOrder: number }) => a.sortOrder - b.sortOrder;

/** Every category and its rules: the apps take their words (job/session/event) from here. */
@Injectable()
export class ListCategoriesUseCase {
  constructor(@Inject(CATEGORY_REPOSITORY) private readonly categories: CategoryRepository) {}

  async execute(): Promise<Category[]> {
    return (await this.categories.list()).sort(bySortOrder).map((c) => ({ id: c.id, slug: c.slug, name: c.name, ...c.rules, hidden: c.hidden }));
  }
}

/** Visible areas: live ones can be picked, coming-soon ones are shown greyed out. */
@Injectable()
export class ListAreasUseCase {
  constructor(@Inject(AREA_REPOSITORY) private readonly areas: AreaRepository) {}

  async execute(): Promise<Area[]> {
    return (await this.areas.list())
      .filter((a) => a.isVisible)
      .sort(bySortOrder)
      .map((a) => ({ id: a.id, slug: a.slug, name: a.name, status: a.status }));
  }
}
