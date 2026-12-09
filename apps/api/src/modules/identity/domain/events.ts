import type { Locale, UserKind, VerificationPurpose } from '@sernus/contracts';
import type { DomainEvent } from '../../../shared/domain/index.js';

/** The account is active: its phone was verified at sign-up. Ids only, never contact details. */
export type UserRegistered = DomainEvent<'UserRegistered', { userId: string; kind: UserKind; locale: Locale }>;

/** A code was accepted, at sign-up or when changing the phone. */
export type PhoneVerified = DomainEvent<'PhoneVerified', { userId: string; purpose: VerificationPurpose }>;
