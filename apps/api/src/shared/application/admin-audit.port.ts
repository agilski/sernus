/** One thing a Sernus admin did (or the admin command did): who, what, when, on what. */
export interface AdminAuditRecord {
  /** The admin who acted; null for the admin command. */
  adminId: string | null;
  /** `admin.<what>` for account events (`admin.logged_in`), `<area>.<what>` for actions (`provider.suspended`). */
  action: string;
  targetType?: string;
  targetId?: string;
  /** Ids and plain facts only (counts, reasons as codes), never personal data. */
  details?: Record<string, string | number | boolean | null>;
  at: Date;
}

/**
 * The admin log (product.md → Sernus admin: every admin action is recorded). Append-only. Actions
 * that change data write their entry in the same transaction (see the Prisma implementation's
 * `append`); log-in events and reads that reveal data use `record`.
 */
export interface AdminAuditLog {
  record(entry: AdminAuditRecord): Promise<void>;
}

export const ADMIN_AUDIT_LOG = Symbol('AdminAuditLog');
