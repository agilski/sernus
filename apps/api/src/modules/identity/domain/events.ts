import type { CustomerSanctionReason, Locale, UserKind, VerificationPurpose } from '@sernus/contracts';
import type { DomainEvent } from '../../../shared/domain/index.js';

/** The account is active: its phone was verified at sign-up. Ids only, never contact details. */
export type UserRegistered = DomainEvent<'UserRegistered', { userId: string; kind: UserKind; locale: Locale }>;

/** A code was accepted, at sign-up or when changing the phone. */
export type PhoneVerified = DomainEvent<'PhoneVerified', { userId: string; purpose: VerificationPurpose }>;

/** The user asked for a new email confirmation link; the worker issues and sends it. */
export type EmailConfirmationRequested = DomainEvent<'EmailConfirmationRequested', { userId: string }>;

/**
 * Someone asked for a password reset; the worker issues and sends the link, so the token is never
 * stored or queued in readable form. `userId` is null when no account confirmed the email: the
 * event is still written, so known and unknown emails take the same time, and the worker skips it.
 */
export type PasswordResetRequested = DomainEvent<'PasswordResetRequested', { userId: string | null }>;

/**
 * The account was deleted (CA-18): its personal data is gone, the id stays so past bookings still
 * point at it. Other modules drop what they keep only for the person (saved providers, push).
 */
export type UserDeleted = DomainEvent<'UserDeleted', { userId: string; kind: UserKind }>;

/**
 * Sernus moved the account's email (13.3): the worker tells the old confirmed address, kept on the
 * notice row only until it is sent. Ids only.
 */
export type EmailChangedBySupport = DomainEvent<'EmailChangedBySupport', { userId: string; noticeId: string }>;

/** Sernus warned a customer (13.3): they get a line and push naming the reason. Ids and codes only. */
export type CustomerWarned = DomainEvent<'CustomerWarned', { userId: string; warningId: string; reason: CustomerSanctionReason; hasNote: boolean }>;

/** Sernus banned a customer (13.3): booking cancels their unconfirmed work; they are told. */
export type CustomerBanned = DomainEvent<'CustomerBanned', { userId: string; reason: CustomerSanctionReason; hasNote: boolean }>;

/** Sernus lifted a ban. */
export type CustomerUnbanned = DomainEvent<'CustomerUnbanned', { userId: string }>;
