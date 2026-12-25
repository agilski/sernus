import { ApiRequestError } from './api-error';
import { problemOf } from './problem';

describe('problemOf', () => {
  it('is the API code of a refused call, with its details', () => {
    expect(problemOf(new ApiRequestError('LOG_IN_LOCKED', 422, { retryAt: '2026-12-25T10:15:00.000Z' }))).toEqual({
      code: 'LOG_IN_LOCKED',
      details: { retryAt: '2026-12-25T10:15:00.000Z' },
      issues: [],
    });
  });

  it('is OFFLINE when the request never reached the API', () => {
    expect(problemOf(new TypeError('Network request failed'))).toMatchObject({ code: 'OFFLINE' });
  });

  it('is FAILED for anything else', () => {
    expect(problemOf(new Error('boom'))).toMatchObject({ code: 'FAILED' });
    expect(problemOf(null)).toBeNull();
  });
});
