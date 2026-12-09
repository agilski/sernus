import { newId } from '../../domain/id.js';
import { currentRequestId, runWithRequestContext } from '../request-context/request-context.js';

/** Context carried in every job's data, so API and worker log lines for one request link up. */
export interface JobContext {
  requestId?: string;
}

export type WithJobContext<T> = T & { _ctx: JobContext };

/** Use for every job's data when enqueuing: adds the current request id. */
export const withJobContext = <T extends object>(data: T): WithJobContext<T> => {
  const requestId = currentRequestId();
  return { ...data, _ctx: requestId ? { requestId } : {} };
};

export const requestIdOfJob = (job: { data: unknown }): string | undefined => {
  const ctx = (job.data as { _ctx?: JobContext } | null | undefined)?._ctx;
  return typeof ctx?.requestId === 'string' ? ctx.requestId : undefined;
};

/** Runs a processor inside the job's request context (a new id when the job has none). */
export const runInJobContext = <T>(job: { data: unknown }, fn: () => T): T =>
  runWithRequestContext({ requestId: requestIdOfJob(job) ?? newId() }, fn);
