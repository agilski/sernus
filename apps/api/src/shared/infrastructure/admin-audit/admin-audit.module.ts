import { Global, Module } from '@nestjs/common';
import { ADMIN_AUDIT_LOG } from '../../application/admin-audit.port.js';
import { AdminAuditController } from '../../presentation/admin-audit.controller.js';
import { AdminAuditWriter } from './admin-audit.writer.js';

/** The admin log, for every module (like the outbox): `ADMIN_AUDIT_LOG` in use cases, `AdminAuditWriter.append` in transactions. */
@Global()
@Module({
  controllers: [AdminAuditController],
  providers: [AdminAuditWriter, { provide: ADMIN_AUDIT_LOG, useExisting: AdminAuditWriter }],
  exports: [AdminAuditWriter, ADMIN_AUDIT_LOG],
})
export class AdminAuditModule {}
