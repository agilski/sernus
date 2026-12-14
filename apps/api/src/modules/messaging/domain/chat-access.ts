import type { ChatSenderRole, ProviderMemberRole } from '@sernus/contracts';

/** A time an operator was in a thread: from being given a customer's job until it ended or moved. */
export interface OperatorPeriod {
  userId: string;
  joinedAt: Date;
  leftAt: Date | null;
  /** Their leaving line: the last message they may read (ids are time-ordered). */
  lastMessageId: string | null;
}

export interface ChatViewer {
  userId: string;
  /** The staff account's team membership, null for customers (and staff outside a team). */
  member: { orgId: string; role: ProviderMemberRole } | null;
}

/**
 * What a viewer may do. Null `readUpTo` means everything; else messages up to that id (their
 * leaving line), and `readUntil` is when they left (for the apps).
 */
export interface ChatAccess {
  role: ChatSenderRole;
  canSend: boolean;
  readUntil: Date | null;
  readUpTo: string | null;
}

/**
 * The thread's customer and the business's Owner and Admins always read and write. An operator reads
 * the whole thread (earlier messages too) while one of the customer's jobs is theirs and writes
 * then; after it ends or moves they keep reading up to that moment. Anyone else: null (not found).
 */
export const chatAccess = (viewer: ChatViewer, thread: { customerId: string; orgId: string }, periods: readonly OperatorPeriod[]): ChatAccess | null => {
  if (!viewer.member) return viewer.userId === thread.customerId ? { role: 'customer', canSend: true, readUntil: null, readUpTo: null } : null;
  const { orgId, role } = viewer.member;
  if (orgId !== thread.orgId) return null;
  if (role === 'owner' || role === 'admin') return { role, canSend: true, readUntil: null, readUpTo: null };
  const mine = periods.filter((p) => p.userId === viewer.userId);
  if (mine.length === 0) return null;
  if (mine.some((p) => p.leftAt === null)) return { role, canSend: true, readUntil: null, readUpTo: null };
  const last = mine.reduce((a, b) => (b.leftAt! > a.leftAt! ? b : a));
  return { role, canSend: false, readUntil: last.leftAt, readUpTo: last.lastMessageId };
};
