import { BadRequestException, HttpException, HttpStatus, NotFoundException, type ArgumentsHost } from '@nestjs/common';
import { ApiError } from '@sernus/contracts';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError, TooManyAttemptsError, UnauthorizedError } from '../domain/errors.js';
import { runWithRequestContext } from '../infrastructure/request-context/request-context.js';
import { ApiExceptionFilter } from './api-exception.filter.js';
import { validationException } from './validation.js';

const httpHost = () => {
  const res = { status: vi.fn(), json: vi.fn(), headersSent: false };
  res.status.mockReturnValue(res);
  const host = {
    getType: () => 'http',
    switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ method: 'POST', url: '/bookings' }) }),
  } as unknown as ArgumentsHost;
  const sent = () => ({ status: res.status.mock.calls[0]?.[0] as number, body: ApiError.parse(res.json.mock.calls[0]?.[0]) });
  return { host, sent };
};

const setup = () => {
  const logger = { warn: vi.fn(), error: vi.fn() };
  const reportError = vi.fn();
  return { filter: new ApiExceptionFilter(logger, reportError), logger, reportError };
};

describe('ApiExceptionFilter', () => {
  it.each([
    [new NotFoundError('Booking not found'), 404, 'NOT_FOUND'],
    [new ForbiddenError('Only the assigned operator can start this job'), 403, 'FORBIDDEN'],
    [new ConflictError('This booking was just updated by Siti', { name: 'Siti' }), 409, 'CONFLICT'],
    [new RuleViolationError('BOOKING_LOCKED', 'Cannot cancel within 2 hours'), 422, 'BOOKING_LOCKED'],
    [new UnauthorizedError('SESSION_ENDED', 'Log in again'), 401, 'SESSION_ENDED'],
    [new TooManyAttemptsError('INVITE_LOOKUPS_PAUSED', 'Try again later'), 429, 'INVITE_LOOKUPS_PAUSED'],
  ])('maps the domain error %s to %i %s', (error, status, code) => {
    const { filter } = setup();
    const { host, sent } = httpHost();
    filter.catch(error, host);
    expect(sent().status).toBe(status);
    expect(sent().body.error).toMatchObject({ code, message: error.message });
  });

  it('puts who changed the booking in a conflict', () => {
    const { filter } = setup();
    const { host, sent } = httpHost();
    filter.catch(new ConflictError('This booking was just updated by Siti', { name: 'Siti' }), host);
    expect(sent().body.error.details).toEqual({ changedBy: { name: 'Siti' } });
  });

  it('adds the request id', () => {
    const { filter } = setup();
    const { host, sent } = httpHost();
    runWithRequestContext({ requestId: 'req-1' }, () => filter.catch(new NotFoundError('x'), host));
    expect(sent().body.error.requestId).toBe('req-1');
  });

  it('returns validation issues with their field paths', () => {
    const { filter } = setup();
    const { host, sent } = httpHost();
    filter.catch(
      validationException([
        { message: 'Required', path: ['address', { key: 'line' }] },
        { message: 'Too small', path: [0, 'qty'] },
      ]),
      host,
    );
    expect(sent().status).toBe(400);
    expect(sent().body.error).toMatchObject({
      code: 'VALIDATION_FAILED',
      issues: [
        { path: 'address.line', message: 'Required' },
        { path: '0.qty', message: 'Too small' },
      ],
    });
  });

  it('keeps the code and status of Nest HTTP exceptions', () => {
    const { filter } = setup();
    const { host, sent } = httpHost();
    filter.catch(new HttpException('Key in use', HttpStatus.CONFLICT, { errorCode: 'IDEMPOTENCY_KEY_IN_USE' }), host);
    expect(sent()).toMatchObject({ status: 409, body: { error: { code: 'IDEMPOTENCY_KEY_IN_USE' } } });
  });

  it('reads a code from the exception body, as @nestjs/idempotency sends it', () => {
    const { filter } = setup();
    const { host, sent } = httpHost();
    filter.catch(new HttpException({ statusCode: 422, code: 'IDEMPOTENCY_KEY_REUSED', message: 'Key reused' }, 422), host);
    expect(sent()).toMatchObject({ status: 422, body: { error: { code: 'IDEMPOTENCY_KEY_REUSED', message: 'Key reused' } } });
  });

  it('names plain HTTP exceptions by their status', () => {
    const { filter } = setup();
    const { host, sent } = httpHost();
    filter.catch(new NotFoundException(), host);
    expect(sent().body.error.code).toBe('NOT_FOUND');
    const second = httpHost();
    filter.catch(new BadRequestException(['a', 'b']), second.host);
    expect(second.sent().body.error).toMatchObject({ code: 'BAD_REQUEST', message: 'a; b' });
  });

  it('hides unexpected errors behind a 500, logs and reports them', () => {
    const { filter, logger, reportError } = setup();
    const { host, sent } = httpHost();
    const boom = new Error('connect ECONNREFUSED 10.0.0.1:5432');
    filter.catch(boom, host);
    expect(sent()).toMatchObject({ status: 500, body: { error: { code: 'INTERNAL_ERROR' } } });
    expect(sent().body.error.message).not.toContain('ECONNREFUSED');
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ err: boom, event: 'http.unhandled_error' }), expect.any(String));
    expect(reportError).toHaveBeenCalledWith(boom);
  });

  it('does not report client errors', () => {
    const { filter, reportError } = setup();
    filter.catch(new NotFoundError('x'), httpHost().host);
    expect(reportError).not.toHaveBeenCalled();
  });
});
