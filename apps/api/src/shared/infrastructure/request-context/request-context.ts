import { AsyncLocalStorage } from 'node:async_hooks';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { newId } from '../../domain/id.js';

/** What every log line, queued job and error response can know about the current request. */
export interface RequestContext {
  requestId: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** A client-sent id is kept only when it is short and plain, so it can't forge log lines. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;
const REQUEST_ID = Symbol('sernus.requestId');

type RequestLike = Pick<IncomingMessage, 'headers'> & { [REQUEST_ID]?: string };

/**
 * The request's id: `x-request-id` when the client (or Railway's proxy) sent a safe one,
 * else a new UUIDv7. Remembered on the request, so the logger and the context agree.
 */
export const requestIdFor = (req: RequestLike): string => {
  if (req[REQUEST_ID]) return req[REQUEST_ID];
  const header = req.headers['x-request-id'];
  const incoming = Array.isArray(header) ? header[0] : header;
  const id = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : newId();
  req[REQUEST_ID] = id;
  return id;
};

export const runWithRequestContext = <T>(context: RequestContext, fn: () => T): T => storage.run(context, fn);

export const currentRequestId = (): string | undefined => storage.getStore()?.requestId;

/** Express middleware: opens the request context and echoes the id in `x-request-id`. */
export const requestContextMiddleware = (req: RequestLike, res: ServerResponse, next: () => void): void => {
  const requestId = requestIdFor(req);
  res.setHeader('x-request-id', requestId);
  runWithRequestContext({ requestId }, next);
};
