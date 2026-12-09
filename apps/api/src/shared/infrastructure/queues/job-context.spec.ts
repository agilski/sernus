import { runWithRequestContext, currentRequestId } from '../request-context/request-context.js';
import { requestIdOfJob, runInJobContext, withJobContext } from './job-context.js';

describe('job context', () => {
  it('copies the current request id into the job data', () => {
    const data = runWithRequestContext({ requestId: 'req-9' }, () => withJobContext({ bookingId: 'b-1' }));
    expect(data).toEqual({ bookingId: 'b-1', _ctx: { requestId: 'req-9' } });
  });

  it('leaves the request id out when there is no request', () => {
    expect(withJobContext({ bookingId: 'b-1' })).toEqual({ bookingId: 'b-1', _ctx: {} });
  });

  it('reads the request id back from a job', () => {
    expect(requestIdOfJob({ data: { _ctx: { requestId: 'req-9' } } })).toBe('req-9');
    expect(requestIdOfJob({ data: { bookingId: 'b-1' } })).toBeUndefined();
  });

  it('runs a processor inside the request context of the job', async () => {
    const job = { data: { _ctx: { requestId: 'req-7' } } };
    const seen = await runInJobContext(job, async () => {
      await Promise.resolve();
      return currentRequestId();
    });
    expect(seen).toBe('req-7');
  });

  it('gives a job without a request id its own id', async () => {
    const seen = await runInJobContext({ data: {} }, async () => currentRequestId());
    expect(seen).toEqual(expect.any(String));
  });
});
