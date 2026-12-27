import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';

/** Languages the apps can be shown in. Only `en` ships at launch; `id` is added later without code changes. */
export const Locale = z.enum(['en', 'id']);
export type Locale = z.infer<typeof Locale>;

/**
 * Customer and staff accounts are separate, so one phone can have both. `admin` is a Sernus admin
 * (desktop web): email + password, no phone, and only `@AdminRoute()` routes.
 */
export const UserKind = z.enum(['customer', 'staff', 'admin']);
export type UserKind = z.infer<typeof UserKind>;

/** Codes go by WhatsApp first and fall back to SMS (or the user picks SMS). */
export const VerificationChannel = z.enum(['whatsapp', 'sms']);
export type VerificationChannel = z.infer<typeof VerificationChannel>;

/** Codes are used only at sign-up and when changing the phone, never for every log in. */
export const VerificationPurpose = z.enum(['sign_up', 'change_phone']);
export type VerificationPurpose = z.infer<typeof VerificationPurpose>;

const INDONESIAN_MOBILE = /^\+628\d{8,11}$/;

/**
 * Indonesian mobile number in E.164 (`+628…`), or null. Accepts `08…`, `628…` and `+628…`
 * with spaces, dashes, dots or brackets. Landlines (`021…`) and foreign numbers are refused:
 * codes go by WhatsApp or SMS.
 */
export const normalizeIndonesianPhone = (raw: string): string | null => {
  const digits = raw.replace(/[\s\-.()]/g, '');
  const e164 = digits.startsWith('+62')
    ? digits
    : digits.startsWith('62')
      ? `+${digits}`
      : digits.startsWith('0')
        ? `+62${digits.slice(1)}`
        : digits;
  return INDONESIAN_MOBILE.test(e164) ? e164 : null;
};

/** Phone number input: parses to E.164 (`+6281234567890`). */
export const PhoneNumber = z.string().transform((raw, ctx) => {
  const phone = normalizeIndonesianPhone(raw);
  if (!phone) {
    ctx.addIssue({ code: 'custom', message: 'Enter an Indonesian mobile number' });
    return z.NEVER;
  }
  return phone;
});

export const Email = z.string().trim().toLowerCase().pipe(z.email());
export const Password = z.string().min(8).max(128);

/** Customer sign-up (C08). The account becomes active once the phone is verified. */
export const SignUpRequest = z.object({
  name: z.string().trim().min(1).max(100),
  phone: PhoneNumber,
  email: Email,
  password: Password,
  acceptTerms: z.literal(true),
  locale: Locale.default('en'),
});
export type SignUpRequest = z.infer<typeof SignUpRequest>;

/** Where the code went and when the next one may be asked for. */
export const VerificationSent = z.object({
  channel: VerificationChannel,
  expiresAt: UtcTimestamp,
  resendAvailableAt: UtcTimestamp,
});
export type VerificationSent = z.infer<typeof VerificationSent>;

/**
 * Secret for one sign-up attempt, returned once by sign-up and needed to verify or resend.
 * Signing up again with the same unverified phone issues a new token and voids the old one,
 * so whoever started an attempt can only finish their own attempt (no account pre-hijacking).
 */
export const VerificationToken = z.string().min(32).max(128);

export const SignUpResponse = z.object({
  verificationToken: VerificationToken,
  verification: VerificationSent,
});
export type SignUpResponse = z.infer<typeof SignUpResponse>;

export const VerifyPhoneRequest = z.object({
  verificationToken: VerificationToken,
  code: z.string().regex(/^\d{6}$/),
});
export type VerifyPhoneRequest = z.infer<typeof VerifyPhoneRequest>;

/**
 * A logged-in device. The access token is a short-lived JWT for API calls (`Authorization:
 * Bearer`); the refresh token gets a new pair from `/auth/refresh` and is replaced every time.
 */
export const AuthSession = z.object({
  userId: Id,
  accessToken: z.string(),
  accessTokenExpiresAt: UtcTimestamp,
  refreshToken: z.string(),
  refreshTokenExpiresAt: UtcTimestamp,
});
export type AuthSession = z.infer<typeof AuthSession>;

/** Who the access token belongs to (`GET /auth/session`); the server checks the session is still active. */
export const CurrentSession = z.object({
  userId: Id,
  kind: UserKind,
  /** False until the email link is opened: Profile shows a reminder with resend. */
  emailConfirmed: z.boolean(),
});
export type CurrentSession = z.infer<typeof CurrentSession>;

/**
 * Secret from an emailed link (confirm email, reset password). The link carries it after `#`, so
 * it never reaches a server log; the page posts it here. Single use; only the newest link works.
 */
export const EmailLinkToken = z.string().min(32).max(128);

/** Confirm the email (CA-14): the page the confirmation link opens posts its token. */
export const ConfirmEmailRequest = z.object({ token: EmailLinkToken });
export type ConfirmEmailRequest = z.infer<typeof ConfirmEmailRequest>;

export const EmailConfirmed = z.object({ emailConfirmedAt: UtcTimestamp });
export type EmailConfirmed = z.infer<typeof EmailConfirmed>;

/**
 * Forgot password (CA-11, PA-03): a reset link goes to this email if an account of the kind has
 * confirmed it. The answer is the same either way, so it reveals nothing.
 */
export const ForgotPasswordRequest = z.object({ email: Email });
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequest>;

/** Set a new password from a reset link (30 minutes). Every other session ends; the answer is an `AuthSession` for this device. */
export const ResetPasswordRequest = z.object({ token: EmailLinkToken, password: Password });
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequest>;

/** Whose account a reset link is for, asked before Set a new password (the link stays unused). */
export const ResetLinkPreviewRequest = z.object({ token: EmailLinkToken });
export type ResetLinkPreviewRequest = z.infer<typeof ResetLinkPreviewRequest>;

/** The link's account: its id (to compare with who is logged in) and its email masked (`t***@gmail.com`). */
export const ResetLinkPreview = z.object({ userId: Id, email: z.string() });
export type ResetLinkPreview = z.infer<typeof ResetLinkPreview>;

/** The code was right: the account is active and this device is logged in. */
export const VerifyPhoneResponse = AuthSession.extend({
  phoneVerifiedAt: UtcTimestamp,
});
export type VerifyPhoneResponse = z.infer<typeof VerifyPhoneResponse>;

/** Log in (CA-09, PA-01): phone + password. Any non-empty password is checked, so rule changes never lock anyone out. */
export const LogInRequest = z.object({
  phone: PhoneNumber,
  password: z.string().min(1).max(128),
});
export type LogInRequest = z.infer<typeof LogInRequest>;

/** Refresh, log out and log out of all devices all take the device's refresh token. */
export const RefreshTokenRequest = z.object({
  refreshToken: z.string().min(32).max(128),
});
export type RefreshTokenRequest = z.infer<typeof RefreshTokenRequest>;

/** "Resend code" or "Send by SMS" on the verify screen. */
export const ResendVerificationCodeRequest = z.object({
  verificationToken: VerificationToken,
  channel: VerificationChannel.optional(),
});
export type ResendVerificationCodeRequest = z.infer<typeof ResendVerificationCodeRequest>;

/** The logged-in account (`GET /user`, Profile → Account details). */
/** Why Sernus warned or banned a customer (13.3, GAP-19): a code the apps translate. */
export const CustomerSanctionReason = z.enum(['abusive_behaviour', 'no_shows', 'paying_outside', 'other']);
export type CustomerSanctionReason = z.infer<typeof CustomerSanctionReason>;

export const SANCTION_NOTE_MAX = 500;

/** A Sernus ban: the account is read-only (no booking, quote requests or chat). The note is Sernus's own words. */
export const CustomerBan = z.object({ reason: CustomerSanctionReason, note: z.string().nullable(), at: UtcTimestamp });
export type CustomerBan = z.infer<typeof CustomerBan>;

export const CustomerWarning = z.object({ id: Id, reason: CustomerSanctionReason, note: z.string().nullable(), at: UtcTimestamp });
export type CustomerWarning = z.infer<typeof CustomerWarning>;

export const Profile = z.object({
  userId: Id,
  kind: UserKind,
  name: z.string(),
  /** E.164. */
  phone: z.string(),
  email: z.string(),
  /** False until the email's link is opened: Profile shows a reminder with resend. */
  emailConfirmed: z.boolean(),
  /** A new email waiting for its link; `email` stays in use until then. */
  pendingEmail: z.string().nullable(),
  locale: Locale,
  /** Customers only: a Sernus ban (read-only banner), else null. */
  ban: CustomerBan.nullable(),
  /** Customers only: Sernus's warnings, newest first. */
  warnings: CustomerWarning.array(),
});
export type Profile = z.infer<typeof Profile>;

/** Edit the name or the app language (saved on the account, used for push and emails). */
export const UpdateProfileRequest = z
  .object({ name: z.string().trim().min(1).max(100), locale: Locale })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to change');
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequest>;

/** The current password, asked again before changing the email, phone or password, or deleting the account. */
export const CurrentPassword = z.string().min(1).max(128);

/**
 * Change the email: a link goes to the new one. A confirmed email stays in use until the new one is
 * confirmed; an unconfirmed one is replaced at once. Sending the current email cancels a pending change.
 */
export const ChangeEmailRequest = z.object({ email: Email, password: CurrentPassword });
export type ChangeEmailRequest = z.infer<typeof ChangeEmailRequest>;

/** Change the password; every other device is logged out. */
export const ChangePasswordRequest = z.object({ currentPassword: CurrentPassword, newPassword: Password });
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequest>;

/** Change the phone (CA-15, PA-04): a code goes to the new number (WhatsApp, else SMS, or the channel picked). */
export const ChangePhoneRequest = z.object({
  phone: PhoneNumber,
  password: CurrentPassword,
  channel: VerificationChannel.optional(),
});
export type ChangePhoneRequest = z.infer<typeof ChangePhoneRequest>;

/** The code sent to the new number; the right one switches the phone and logs out every other device. */
export const ConfirmPhoneChangeRequest = z.object({ code: z.string().regex(/^\d{6}$/) });
export type ConfirmPhoneChangeRequest = z.infer<typeof ConfirmPhoneChangeRequest>;

export const PhoneChanged = z.object({ phone: z.string() });
export type PhoneChanged = z.infer<typeof PhoneChanged>;

/** Delete the account (CA-18, CA-19, GAP-13): needs the password; refused while something blocks it. */
export const DeleteAccountRequest = z.object({ password: CurrentPassword });
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequest>;

/** Why deleting the account was refused (`ACCOUNT_DELETION_BLOCKED`, `details.reason`). */
export const AccountDeletionBlocker = z.enum([
  /** A customer with a booking or quote still going: finish or cancel it first. */
  'ongoing_service',
  /** A staff account still in a team: the Owner removes them first (jobs reassigned). */
  'in_team',
  /** Banned by Sernus (13.3): only Sernus support can delete it, so the phone isn't freed to start over. */
  'banned',
]);
export type AccountDeletionBlocker = z.infer<typeof AccountDeletionBlocker>;

/** How many addresses a customer can save (decided 2026-12-10). */
export const MAX_SAVED_ADDRESSES = 10;

/** A customer's saved address (CA-16): at most 10, exactly one default (prefilled on the booking form). */
export const SavedAddress = z.object({
  id: Id,
  label: z.string(),
  address: z.string(),
  lat: z.number(),
  lng: z.number(),
  /** For the provider ("Blue gate, next to the bakery"); null when none. */
  note: z.string().nullable(),
  isDefault: z.boolean(),
});
export type SavedAddress = z.infer<typeof SavedAddress>;

const AddressFields = z.object({
  label: z.string().trim().min(1).max(50),
  address: z.string().trim().min(1).max(500),
  /** From the map pin; required, so distance and service-area checks always work. */
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Optional, for the provider; blank or null clears it. */
  note: z.string().trim().max(200).nullable().optional(),
});

/** The first address becomes the default; `makeDefault` moves the default to this one. */
export const CreateAddressRequest = AddressFields.extend({ makeDefault: z.boolean().optional() });
export type CreateAddressRequest = z.infer<typeof CreateAddressRequest>;

/** `makeDefault: true` moves the default here; the default can't be unset, only moved. */
export const UpdateAddressRequest = AddressFields.partial()
  .extend({ makeDefault: z.boolean().optional() })
  .refine((body) => Object.keys(body).length > 0, 'Nothing to change');
export type UpdateAddressRequest = z.infer<typeof UpdateAddressRequest>;

export const PushPlatform = z.enum(['android', 'ios']);
export type PushPlatform = z.infer<typeof PushPlatform>;

/** This device's push token (FCM); one per logged-in device, removed on log out. */
export const RegisterPushTokenRequest = z.object({ token: z.string().min(1).max(4096), platform: PushPlatform });
export type RegisterPushTokenRequest = z.infer<typeof RegisterPushTokenRequest>;

/** Sernus admin log in (SA-01): email + password, same lockout as the apps. */
export const AdminLogInRequest = z.object({ email: Email, password: z.string().min(1).max(128) });
export type AdminLogInRequest = z.infer<typeof AdminLogInRequest>;

/** A Sernus admin's password, set with the admin command: longer than an app password. */
export const AdminPassword = z.string().min(12).max(128);

/** One line of the admin log (who, what, when). `adminId` is null for actions run by the admin command. */
export const AdminAuditEntry = z.object({
  id: Id,
  adminId: Id.nullable(),
  /** `admin.<what>`, e.g. `admin.logged_in`, `admin.log_in_failed`, `provider.suspended`. */
  action: z.string(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  at: UtcTimestamp,
});
export type AdminAuditEntry = z.infer<typeof AdminAuditEntry>;

/** `error.code` values from the identity endpoints; clients show their own text for each. */
export const IdentityErrorCode = z.enum([
  /** A verified account of this kind already has the phone: offer log in or forgot password. */
  'PHONE_TAKEN',
  /** Another account of this kind has already confirmed this email (when confirming it). */
  'EMAIL_TAKEN',
  /** Wrong code; `details.attemptsLeft`. */
  'VERIFICATION_CODE_INVALID',
  /** Older than 10 minutes: ask for a new one. */
  'VERIFICATION_CODE_EXPIRED',
  /** 5 wrong codes: paused until `details.retryAt` (15 minutes). */
  'VERIFICATION_LOCKED',
  /** A new code can be asked for at `details.retryAt`. */
  'VERIFICATION_RESEND_TOO_SOON',
  /** Too many codes sent in the last hour; `details.retryAt`. */
  'VERIFICATION_SEND_LIMIT',
  /** Neither WhatsApp nor SMS took the code. */
  'VERIFICATION_SEND_FAILED',
  /** The phone is already verified. */
  'PHONE_ALREADY_VERIFIED',
  /** Wrong phone or password (also for an unknown or unverified phone, so it reveals nothing). */
  'INVALID_CREDENTIALS',
  /** 5 wrong passwords: log in paused until `details.retryAt` (15 minutes). */
  'LOG_IN_LOCKED',
  /**
   * The refresh token is unknown, expired, logged out or was already used, or the access token's
   * session has ended (logged out, logged out of all devices, a copied refresh token): log in again.
   */
  'SESSION_ENDED',
  /** No access token, or one that isn't valid (bad signature, malformed): log in again. */
  'UNAUTHENTICATED',
  /** The access token is past its 15 minutes: refresh, then retry the request. */
  'ACCESS_TOKEN_EXPIRED',
  /** The email link is unknown, already used, past its time, replaced by a newer one, or for an old email: ask for a new link. */
  'EMAIL_LINK_EXPIRED',
  /** The email is already confirmed: nothing to resend. */
  'EMAIL_ALREADY_CONFIRMED',
  /** A new confirmation link can be asked for at `details.retryAt`. */
  'EMAIL_RESEND_TOO_SOON',
  /** Too many links sent in the last hour; `details.retryAt`. */
  'EMAIL_SEND_LIMIT',
  /** The verification token is unknown, was replaced by a later sign-up, or its sign-up finished: sign up again. */
  'SIGN_UP_EXPIRED',
  /** The current password asked again (profile changes, delete account) is wrong; `details.attemptsLeft`. 5 in a row pause log in too. */
  'WRONG_PASSWORD',
  /** The new phone is the account's current one. */
  'PHONE_UNCHANGED',
  /** No code to the new number is waiting (ask for one first), or it was already used. */
  'PHONE_CHANGE_EXPIRED',
  /** Something blocks deleting the account; `details.reason` is an `AccountDeletionBlocker`. */
  'ACCOUNT_DELETION_BLOCKED',
  /** Already 10 saved addresses; `details.max`. */
  'ADDRESS_LIMIT',
  /** The default address can't be unset: make another address the default instead. */
  'DEFAULT_ADDRESS_REQUIRED',
]);
export type IdentityErrorCode = z.infer<typeof IdentityErrorCode>;
