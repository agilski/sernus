import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AdminAuditEntry } from '@sernus/contracts';
import { AdminAuditWriter } from '../infrastructure/admin-audit/admin-audit.writer.js';
import { AdminRoute } from './auth.js';

/** The admin log for the Sernus admin (S01): the newest 100 entries. Paging and filters come with 17.1. */
@ApiTags('admin')
@ApiBearerAuth()
@AdminRoute()
@Controller('admin/audit-log')
export class AdminAuditController {
  constructor(private readonly audit: AdminAuditWriter) {}

  @ApiOperation({ summary: 'Read the admin audit log' })
  @Get()
  @ApiResponse({ status: 200, description: 'Newest entries first', standardSchema: AdminAuditEntry.array() })
  async latest(): Promise<AdminAuditEntry[]> {
    const rows = await this.audit.latest(100);
    return rows.map(({ id, adminId, action, targetType, targetId, at }) => ({ id, adminId, action, targetType, targetId, at: at.toISOString() }));
  }
}
