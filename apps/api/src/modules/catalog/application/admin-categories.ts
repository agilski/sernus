import { Inject, Injectable } from '@nestjs/common';
import { OTHER_CATEGORY } from '@sernus/contracts';
import type {
  AdminCategory,
  AdminCategoryOrderRequest,
  AdminCategoryVersionRequest,
  AdminCreateCategoryRequest,
  AdminUpdateCategoryRequest,
} from '@sernus/contracts';
import type { AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { ConflictError, NotFoundError, RuleViolationError, newId } from '../../../shared/domain/index.js';
import { Category } from '../domain/category.js';
import { CATEGORY_REPOSITORY, CATEGORY_WRITER, type CategoryRepository, type CategoryWriter } from './ports/catalog.repository.js';
import { CategoryUsers, type CategoryUserSource } from './ports/category-users.js';

const OTHER_SORT_ORDER = 1000;

const bySortOrder = (a: Category, b: Category) => a.sortOrder - b.sortOrder;

/**
 * Categories in S01 (13.3): add, edit (name, rules and brief questions), hide and show, delete an
 * unused hidden one, reorder. Rule changes apply to every business in the category at once.
 * Each change is written with its admin log entry; edits, hiding and deleting name the version seen.
 */
@Injectable()
export class AdminCategoriesUseCase {
  constructor(
    @Inject(CATEGORY_REPOSITORY) private readonly categories: CategoryRepository,
    @Inject(CATEGORY_WRITER) private readonly writer: CategoryWriter,
    @Inject(CategoryUsers) private readonly users: CategoryUserSource,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(): Promise<AdminCategory[]> {
    const [all, counts] = await Promise.all([this.categories.list(), this.users.businessesByCategory()]);
    return all.sort(bySortOrder).map((c) => this.#view(c, counts.get(c.id) ?? 0));
  }

  async create(adminId: string, { slug, name }: AdminCreateCategoryRequest): Promise<AdminCategory> {
    const all = await this.categories.list();
    // At the end of the list, before Other (which sits at 1000).
    const last = Math.max(0, ...all.map((c) => c.sortOrder).filter((o) => o < OTHER_SORT_ORDER));
    const category = Category.create({ id: newId(), slug, name, sortOrder: last + 1 });
    await this.writer.create(category, [this.#audit(adminId, 'category.created', category.id, { slug })]);
    return this.#view(category, 0);
  }

  async update(adminId: string, id: string, { version, name, ...rules }: AdminUpdateCategoryRequest): Promise<AdminCategory> {
    const category = await this.#found(id, version);
    category.edit({ name, rules });
    await this.writer.save(category, [this.#audit(adminId, 'category.updated', id, { version })]);
    return this.#reread(id);
  }

  async hide(adminId: string, id: string, { version }: AdminCategoryVersionRequest): Promise<AdminCategory> {
    const category = await this.#found(id, version);
    category.hide();
    await this.writer.save(category, [this.#audit(adminId, 'category.hidden', id, {})]);
    return this.#reread(id);
  }

  async show(adminId: string, id: string, { version }: AdminCategoryVersionRequest): Promise<AdminCategory> {
    const category = await this.#found(id, version);
    category.show();
    await this.writer.save(category, [this.#audit(adminId, 'category.shown', id, {})]);
    return this.#reread(id);
  }

  async delete(adminId: string, id: string, { version }: AdminCategoryVersionRequest): Promise<void> {
    const category = await this.#found(id, version);
    category.assertDeletable((await this.users.businessesByCategory()).get(id) ?? 0);
    await this.writer.delete(category, [this.#audit(adminId, 'category.deleted', id, { slug: category.slug })]);
  }

  /** Every category once, in the new order; Other is left out (it always stays last, at 1000). */
  async reorder(adminId: string, { ids }: AdminCategoryOrderRequest): Promise<AdminCategory[]> {
    const all = await this.categories.list();
    const known = new Set(all.filter((c) => c.slug !== OTHER_CATEGORY).map((c) => c.id));
    if (ids.length !== known.size || ids.some((id) => !known.has(id))) {
      throw new RuleViolationError('CATEGORY_ORDER_INCOMPLETE', 'List every category except Other exactly once');
    }
    await this.writer.reorder(
      ids.map((id, i) => ({ id, sortOrder: i + 1 })),
      [this.#audit(adminId, 'category.reordered', null, { count: ids.length })],
    );
    return this.list();
  }

  /** The category, as long as it is still at the version the admin saw (else 409). */
  async #found(id: string, version: number): Promise<Category> {
    const category = await this.writer.get(id);
    if (!category) throw new NotFoundError('Category not found');
    if (category.version !== version) throw new ConflictError('The category changed meanwhile; reload');
    return category;
  }

  async #reread(id: string): Promise<AdminCategory> {
    const category = await this.writer.get(id);
    if (!category) throw new NotFoundError('Category not found');
    return this.#view(category, (await this.users.businessesByCategory()).get(id) ?? 0);
  }

  #view(c: Category, businesses: number): AdminCategory {
    return { id: c.id, slug: c.slug, name: c.name, ...c.rules, hidden: c.hidden, version: c.version, businesses };
  }

  #audit(adminId: string, action: string, id: string | null, details: AdminAuditRecord['details']): AdminAuditRecord {
    return { adminId, action, targetType: 'category', ...(id && { targetId: id }), details, at: this.clock.now() };
  }
}
