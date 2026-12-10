import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';

/** Languages the apps can be shown in. Only `en` ships at launch; `id` is added later without code changes. */
export const Locale = z.enum(['en', 'id']);
export type Locale = z.infer<typeof Locale>;

/** Customer and staff accounts are separate, so one phone can have both. */
export const UserKind = z.enum(['customer', 'staff']);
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
});
export type CurrentSession = z.infer<typeof CurrentSession>;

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
  /** The verification token is unknown, was replaced by a later sign-up, or its sign-up finished: sign up again. */
  'SIGN_UP_EXPIRED',
]);
export type IdentityErrorCode = z.infer<typeof IdentityErrorCode>;
