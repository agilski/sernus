/** A notice to the old email waiting to go out (or gone: then the address is already cleared). */
export interface PendingEmailChangeNotice {
  id: string;
  userId: string;
  /** Null once sent. */
  oldEmail: string | null;
  sentAt: Date | null;
}

/** Email change notices (13.3); written with the change itself by the user repository. */
export interface EmailChangeNoticeRepository {
  find(id: string): Promise<PendingEmailChangeNotice | null>;
  /** Sent: the old address is cleared, so it is kept no longer than needed. */
  markSent(id: string, now: Date): Promise<void>;
}

export const EMAIL_CHANGE_NOTICE_REPOSITORY = Symbol('EmailChangeNoticeRepository');
