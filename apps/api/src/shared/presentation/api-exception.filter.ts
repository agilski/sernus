import { Catch, HttpException, HttpStatus, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { ApiError } from '@sernus/contracts';
import type { Response } from 'express';
import { DomainError } from '../domain/errors.js';
import { currentRequestId } from '../infrastructure/request-context/request-context.js';

const STATUS_BY_KIND: Record<DomainError['kind'], number> = {
  unauthorized: HttpStatus.UNAUTHORIZED,
  not_found: HttpStatus.NOT_FOUND,
  forbidden: HttpStatus.FORBIDDEN,
  conflict: HttpStatus.CONFLICT,
  rule_violation: HttpStatus.UNPROCESSABLE_ENTITY,
  too_many_attempts: HttpStatus.TOO_MANY_REQUESTS,
};

/** `NOT_FOUND` for 404 and so on, for HTTP exceptions thrown without an errorCode. */
const codeForStatus = (status: number): string =>
  status === 429 ? 'RATE_LIMITED' : (HttpStatus[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'ERROR'));

export interface ErrorLogger {
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

/**
 * Turns every error from an HTTP handler into the one ApiError body. Domain errors map to
 * 401/404/403/409/422/429; Nest HTTP exceptions keep their status and errorCode; anything else is a
 * 500 whose details stay in the logs and Sentry, never in the response.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly logger: ErrorLogger,
    private readonly reportError: (error: unknown) => void,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') throw exception;
    const res = host.switchToHttp().getResponse<Response>();
    const { status, error } = this.toApiError(exception);
    if (status >= 500) {
      this.logger.error({ err: exception, event: 'http.unhandled_error' }, 'Unhandled error');
      this.reportError(exception);
    }
    const body: ApiError = { error: { ...error, ...(currentRequestId() ? { requestId: currentRequestId() } : {}) } };
    res.status(status).json(body);
  }

  private toApiError(exception: unknown): { status: number; error: ApiError['error'] } {
    if (exception instanceof DomainError) {
      return {
        status: STATUS_BY_KIND[exception.kind],
        error: { code: exception.code, message: exception.message, ...(exception.details ? { details: exception.details } : {}) },
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const body = typeof response === 'object' && response !== null ? (response as Record<string, unknown>) : {};
      const message = Array.isArray(body.message)
        ? body.message.join('; ')
        : typeof body.message === 'string'
          ? body.message
          : exception.message;
      const issues = Array.isArray(body.issues) ? (body.issues as ApiError['error']['issues']) : undefined;
      return {
        status,
        error: { code: exception.errorCode ?? (typeof body.code === 'string' ? body.code : codeForStatus(status)), message, ...(issues ? { issues } : {}) },
      };
    }
    return { status: 500, error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } };
  }
}
