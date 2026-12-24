import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';
import { AccountDeletionBlocker, CustomerBan, CustomerSanctionReason, CustomerWarning, Email, SANCTION_NOTE_MAX } from './identity.js';
import { ProviderMemberRole } from './roles.js';

/**
 * Account support (S01 Accounts, 13.3): Sernus helps a customer or staff member who can't help
 * themselves. Every action records how Sernus checked who was asking, as a code only (no notes).
 */
export const SupportCheck = z.enum([
  /** Sernus called the account's phone number. */
  'phone_call',
  /** The request came from the account's phone number on WhatsApp. */
  'whatsapp',
  /** The person showed an ID document matching the account's name. */
  'id_document',
  /** The business's Owner confirmed an Admin or Operator of their team (never for the Owner themselves). */
  'owner_confirmed',
  'other',
]);
export type SupportCheck = z.infer<typeof SupportCheck>;

export const SupportAction = z.enum(['unlock', 'change_email', 'resend_link', 'delete']);
export type SupportAction = z.infer<typeof SupportAction>;

/** The account a check is for: its kind and, for staff, its role in their team (null without one). */
export interface SupportAccount {
  kind: 'customer' | 'staff';
  teamRole: ProviderMemberRole | null;
}

/**
 * Whether a check is enough for an action. `owner_confirmed` counts only for an Admin or Operator
 * in a team: an Owner can't vouch for themselves, and staff with no team have no Owner to ask. A
 * staff account's email (where its reset links go) moves only with the Owner or an ID document.
 */
export const supportCheckAllowed = (check: SupportCheck, account: SupportAccount, action: SupportAction): boolean => {
  if (check === 'owner_confirmed' && (account.kind !== 'staff' || account.teamRole === null || account.teamRole === 'owner')) {
    return false;
  }
  if (account.kind === 'staff' && action === 'change_email') return check === 'owner_confirmed' || check === 'id_document';
  return true;
};

/** `+6281234567890` → `+6281******7890`: the country code, operator prefix and last 4 digits. */
export const maskPhone = (phone: string): string =>
  phone.length <= 9 ? phone : `${phone.slice(0, 5)}${'*'.repeat(phone.length - 9)}${phone.slice(-4)}`;

/** `tara.wijaya@gmail.com` → `t***@gmail.com`. */
export const maskEmail = (email: string): string => {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
};

/** Find an account: a phone number, an exact email, or part of a name. */
export const AdminAccountQuery = z.object({ q: z.string().trim().min(2).max(100) });
export type AdminAccountQuery = z.infer<typeof AdminAccountQuery>;

export const AdminSupportRequest = z.object({ check: SupportCheck });
export type AdminSupportRequest = z.infer<typeof AdminSupportRequest>;

/** The new email applies at once, unconfirmed, and a confirmation link goes to it. */
export const AdminChangeEmailRequest = z.object({ check: SupportCheck, email: Email });
export type AdminChangeEmailRequest = z.infer<typeof AdminChangeEmailRequest>;

export const SupportLink = z.enum(['confirm_email', 'reset_password']);
export type SupportLink = z.infer<typeof SupportLink>;

export const AdminResendLinkRequest = z.object({ check: SupportCheck, link: SupportLink });
export type AdminResendLinkRequest = z.infer<typeof AdminResendLinkRequest>;

const SanctionNote = z
  .string()
  .trim()
  .max(SANCTION_NOTE_MAX)
  .nullish()
  .transform((note) => (note ? note : null));

/** Warn a customer (13.3): they get a line and push naming the reason; the note shows in the app only. */
export const AdminWarnRequest = z.object({ reason: CustomerSanctionReason, note: SanctionNote });
export type AdminWarnRequest = z.infer<typeof AdminWarnRequest>;

/** Ban a customer (13.3): read-only account; unconfirmed bookings cancelled; booked ones go ahead. */
export const AdminBanRequest = z.object({ reason: CustomerSanctionReason, note: SanctionNote });
export type AdminBanRequest = z.infer<typeof AdminBanRequest>;

const SupportKind = z.enum(['customer', 'staff']);

/** One search hit. Contacts are masked: Sernus never reads a full phone or email here. */
export const AdminAccountSummary = z.object({
  id: Id,
  kind: SupportKind,
  name: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  createdAt: UtcTimestamp,
});
export type AdminAccountSummary = z.infer<typeof AdminAccountSummary>;

export const AdminAccountView = AdminAccountSummary.extend({
  emailConfirmed: z.boolean(),
  pendingEmail: z.string().nullable(),
  logInLockedUntil: UtcTimestamp.nullable(),
  team: z.object({ orgId: Id, role: ProviderMemberRole }).nullable(),
  /** Why deleting would be refused now, or null. */
  deletionBlocker: AccountDeletionBlocker.nullable(),
  /** Customers only. */
  ban: CustomerBan.nullable(),
  warnings: CustomerWarning.array(),
});
export type AdminAccountView = z.infer<typeof AdminAccountView>;

/** Why Sernus needs to see a full contact (SA-05). A code only: no notes. */
export const RevealReason = z.enum(['support_request', 'report', 'legal_request', 'other']);
export type RevealReason = z.infer<typeof RevealReason>;

export const ContactField = z.enum(['phone', 'email']);
export type ContactField = z.infer<typeof ContactField>;

/**
 * Show one masked contact in full (SA-05). One field per request, each written to the admin log
 * with its reason (never the value). The account holder isn't told.
 */
export const AdminRevealRequest = z.object({ field: ContactField, reason: RevealReason }).strict();
export type AdminRevealRequest = z.infer<typeof AdminRevealRequest>;

/** The one field in full; for the email, the email waiting to be confirmed comes with it (else null). */
export const AdminRevealedContact = z.object({
  field: ContactField,
  value: z.string().nullable(),
  pendingEmail: z.string().nullable(),
});
export type AdminRevealedContact = z.infer<typeof AdminRevealedContact>;
