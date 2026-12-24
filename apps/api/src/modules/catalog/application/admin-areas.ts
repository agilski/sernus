import { Inject, Injectable } from '@nestjs/common';
import type { AdminArea, AdminAreaOrderRequest, AdminAreaVersionRequest, AdminRenameAreaRequest } from '@sernus/contracts';
import type { AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/index.js';
import type { Area } from '../domain/area.js';
import { AREA_REPOSITORY, AREA_WRITER, type AreaRepository, type AreaWriter } from './ports/catalog.repository.js';
import { CatalogUsers, type CatalogUserSource } from './ports/catalog-users.js';

const bySortOrder = (a: Area, b: Area) => a.sortOrder - b.sortOrder;

/**
 * Areas in S01 (13.3): rename, reorder, hide and show, and set a coming-soon city live once its
 * boundary is loaded. New cities come by migration. A hidden area can't be newly picked or used as
 * a customer city filter; businesses already serving it carry on. Each change is in the admin log.
 */
@Injectable()
export class AdminAreasUseCase {
  constructor(
    @Inject(AREA_REPOSITORY) private readonly areas: AreaRepository,
    @Inject(AREA_WRITER) private readonly writer: AreaWriter,
    @Inject(CatalogUsers) private readonly users: CatalogUserSource,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(): Promise<AdminArea[]> {
    const [all, counts] = await Promise.all([this.areas.list(), this.users.businessesByArea()]);
    return all.sort(bySortOrder).map((a) => this.#view(a, counts.get(a.id) ?? 0));
  }

  async rename(adminId: string, id: string, { version, name }: AdminRenameAreaRequest): Promise<AdminArea> {
    return this.#change(adminId, id, version, 'area.renamed', (a) => a.rename(name), { version });
  }

  async hide(adminId: string, id: string, { version }: AdminAreaVersionRequest): Promise<AdminArea> {
    return this.#change(adminId, id, version, 'area.hidden', (a) => a.hide());
  }

  async show(adminId: string, id: string, { version }: AdminAreaVersionRequest): Promise<AdminArea> {
    return this.#change(adminId, id, version, 'area.shown', (a) => a.show());
  }

  async goLive(adminId: string, id: string, { version }: AdminAreaVersionRequest): Promise<AdminArea> {
    return this.#change(adminId, id, version, 'area.went_live', (a) => a.goLive());
  }

  /** Every area once, in the new order. */
  async reorder(adminId: string, { ids }: AdminAreaOrderRequest): Promise<AdminArea[]> {
    const known = new Set((await this.areas.list()).map((a) => a.id));
    if (ids.length !== known.size || ids.some((id) => !known.has(id))) {
      throw new RuleViolationError('AREA_ORDER_INCOMPLETE', 'List every area exactly once');
    }
    await this.writer.reorder(
      ids.map((id, i) => ({ id, sortOrder: i + 1 })),
      [this.#audit(adminId, 'area.reordered', null, { count: ids.length })],
    );
    return this.list();
  }

  async #change(adminId: string, id: string, version: number, action: string, apply: (a: Area) => void, details: AdminAuditRecord['details'] = {}): Promise<AdminArea> {
    const area = await this.writer.get(id);
    if (!area) throw new NotFoundError('Area not found');
    if (area.version !== version) throw new ConflictError('The area changed meanwhile; reload');
    apply(area);
    await this.writer.save(area, [this.#audit(adminId, action, id, details)]);
    const saved = await this.writer.get(id);
    if (!saved) throw new NotFoundError('Area not found');
    return this.#view(saved, (await this.users.businessesByArea()).get(id) ?? 0);
  }

  #view(a: Area, businesses: number): AdminArea {
    return { id: a.id, slug: a.slug, name: a.name, status: a.status, hidden: a.hidden, boundaryLoaded: a.boundaryLoaded, version: a.version, businesses };
  }

  #audit(adminId: string, action: string, id: string | null, details: AdminAuditRecord['details']): AdminAuditRecord {
    return { adminId, action, targetType: 'area', ...(id && { targetId: id }), details, at: this.clock.now() };
  }
}
