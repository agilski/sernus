import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { AdminAuditLog, AdminAuditRecord } from '../../application/admin-audit.port.js';
import { newId } from '../../domain/id.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { currentRequestId } from '../request-context/request-context.js';

/**
 * Writes the admin log (`platform.admin_audit_log`, append-only in the database). An admin action
 * that changes data records itself in the same transaction, like an outbox event:
 *
 *   await prisma.$transaction(async (tx) => {
 *     await tx.providerOrg.update(…);
 *     await adminAudit.append(tx, [{ adminId, action: 'provider.suspended', targetType: 'provider', targetId, at }]);
 *   });
 */
@Injectable()
export class AdminAuditWriter implements AdminAuditLog {
  constructor(private readonly prisma: PrismaService) {}

  async append(tx: Prisma.TransactionClient, entries: readonly AdminAuditRecord[]): Promise<void> {
    if (entries.length === 0) return;
    const requestId = currentRequestId() ?? null;
    await tx.adminAuditEntry.createMany({
      data: entries.map((e) => ({
        id: newId(),
        adminId: e.adminId,
        action: e.action,
        targetType: e.targetType ?? null,
        targetId: e.targetId ?? null,
        details: e.details ?? undefined,
        requestId,
        at: e.at,
      })),
    });
  }

  /** One entry on its own (log-in events, revealing a contact). */
  async record(entry: AdminAuditRecord): Promise<void> {
    await this.append(this.prisma, [entry]);
  }

  /** The newest entries first (admin log view, roadmap 17.1). */
  async latest(limit: number) {
    return this.prisma.adminAuditEntry.findMany({ orderBy: [{ at: 'desc' }, { id: 'desc' }], take: limit });
  }
}
