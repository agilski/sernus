import { ApiRequestError, unwrap } from './api-error';

const response = (status: number) => new Response(null, { status });

describe('unwrap', () => {
  it('returns the data of a successful call', () => {
    expect(unwrap({ data: { ok: true }, response: response(200) })).toEqual({ ok: true });
  });

  it('accepts a call that answers with no body', () => {
    expect(unwrap({ data: undefined, response: response(204) })).toBeUndefined();
  });

  it('throws the API error code, details and status', () => {
    const error = { error: { code: 'LOG_IN_LOCKED', message: 'Locked', details: { retryAt: '2026-12-25T10:15:00.000Z' } } };

    const thrown = catchError(() => unwrap({ error, response: response(422) }));

    expect(thrown).toBeInstanceOf(ApiRequestError);
    expect(thrown).toMatchObject({ code: 'LOG_IN_LOCKED', status: 422, details: { retryAt: '2026-12-25T10:15:00.000Z' } });
  });

  it('keeps the field problems of a validation error', () => {
    const error = { error: { code: 'VALIDATION_FAILED', message: 'Invalid', issues: [{ path: 'phone', message: 'Enter an Indonesian mobile number' }] } };

    expect(catchError(() => unwrap({ error, response: response(400) }))).toMatchObject({ issues: [{ path: 'phone' }] });
  });

  it('calls an error without the API error shape UNKNOWN', () => {
    expect(catchError(() => unwrap({ error: 'Bad gateway', response: response(502) }))).toMatchObject({ code: 'UNKNOWN', status: 502 });
  });
});

function catchError(run: () => unknown) {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected an error');
}
