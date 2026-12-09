import { version } from 'uuid';
import { currentRequestId, requestIdFor, runWithRequestContext } from './request-context.js';

const req = (headers: Record<string, string> = {}) => ({ headers }) as Parameters<typeof requestIdFor>[0];

describe('requestIdFor', () => {
  it('uses the incoming x-request-id when it is safe', () => {
    expect(requestIdFor(req({ 'x-request-id': 'abc-123_DEF' }))).toBe('abc-123_DEF');
  });

  it('generates a UUIDv7 when there is no header', () => {
    expect(version(requestIdFor(req()))).toBe(7);
  });

  it('ignores a header that is too long or has unsafe characters', () => {
    expect(requestIdFor(req({ 'x-request-id': 'a'.repeat(129) }))).not.toHaveLength(129);
    expect(requestIdFor(req({ 'x-request-id': 'bad id\n{"level":60}' }))).not.toContain(' ');
  });

  it('returns the same id every time for one request', () => {
    const r = req();
    expect(requestIdFor(r)).toBe(requestIdFor(r));
  });
});

describe('request context', () => {
  it('exposes the request id inside the context, across awaits', async () => {
    const seen = await runWithRequestContext({ requestId: 'req-1' }, async () => {
      await Promise.resolve();
      return currentRequestId();
    });
    expect(seen).toBe('req-1');
  });

  it('has no request id outside a context', () => {
    expect(currentRequestId()).toBeUndefined();
  });
});
