/**
 * Errors the domain and use cases throw. Plain TypeScript: the presentation layer
 * (ApiExceptionFilter) maps them to HTTP 401 / 404 / 403 / 409 / 422 / 429 and the ApiError body.
 */
export abstract class DomainError extends Error {
  abstract readonly kind: 'unauthorized' | 'not_found' | 'forbidden' | 'conflict' | 'rule_violation' | 'too_many_attempts';
  /** Stable machine-readable code sent to clients (`ApiError.error.code`). */
  abstract readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = new.target.name;
    if (details) this.details = details;
  }
}

/** Not logged in, or the credentials or session are no good; `code` says which (`INVALID_CREDENTIALS`, `SESSION_ENDED`). */
export class UnauthorizedError extends DomainError {
  readonly kind = 'unauthorized';

  constructor(
    readonly code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message, details);
  }
}

export class NotFoundError extends DomainError {
  readonly kind = 'not_found';
  readonly code = 'NOT_FOUND';
}

/** Logged in but not allowed; `code` is FORBIDDEN unless a more specific one helps the client (`NOT_A_MEMBER`). */
export class ForbiddenError extends DomainError {
  readonly kind = 'forbidden';

  constructor(
    message: string,
    readonly code: string = 'FORBIDDEN',
    details?: Record<string, unknown>,
  ) {
    super(message, details);
  }
}

/** Lost a `version` check or a race: clients show "This booking was just updated by <name>" and refresh. */
export class ConflictError extends DomainError {
  readonly kind = 'conflict';
  readonly code = 'CONFLICT';

  constructor(message: string, changedBy?: { name: string }) {
    super(message, changedBy ? { changedBy } : undefined);
  }
}

/** A business rule said no (2h lock, one ongoing service, …); `code` names the rule. */
export class RuleViolationError extends DomainError {
  readonly kind = 'rule_violation';

  constructor(
    readonly code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message, details);
  }
}

/** Too many tries of something guessable, so it's paused for a while; `code` says what (`INVITE_LOOKUPS_PAUSED`). */
export class TooManyAttemptsError extends DomainError {
  readonly kind = 'too_many_attempts';

  constructor(
    readonly code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message, details);
  }
}
