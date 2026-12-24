import type { paths } from '@sernus/api-client';
import type { ApiError } from '@sernus/contracts';
import { http, HttpResponse, type HttpHandler } from 'msw';

/**
 * MSW handlers for client tests, keyed by the API's routes. The types come from the generated
 * `@sernus/api-client` schema, which the API builds from the Zod shapes in `@sernus/contracts`, so a
 * handler answers only routes that exist, with the body that route returns.
 */

export type ApiMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

type Operation<P extends keyof paths, M extends ApiMethod> = NonNullable<paths[P][M]>;

/** Routes that answer the method. */
export type ApiPath<M extends ApiMethod> = {
  [P in keyof paths]: [NonNullable<paths[P][M]>] extends [never] ? never : P;
}[keyof paths];

type SuccessStatus = 200 | 201 | 202 | 204;
type Json<R> = R extends { content: { 'application/json': infer B } } ? B : undefined;
type Responses<P extends keyof paths, M extends ApiMethod> =
  Operation<P, M> extends { responses: infer R } ? R : never;

/** The body a route answers with when it succeeds (`undefined` for 204). */
export type ApiBody<P extends keyof paths, M extends ApiMethod> = Json<
  Responses<P, M>[Extract<keyof Responses<P, M>, SuccessStatus>]
>;

/** The JSON body a route takes. */
export type ApiRequestBody<P extends keyof paths, M extends ApiMethod> =
  Operation<P, M> extends { requestBody?: infer B } ? Json<NonNullable<B>> : undefined;

type PathParams<P extends keyof paths, M extends ApiMethod> =
  Operation<P, M> extends { parameters: { path?: infer T } }
    ? [NonNullable<T>] extends [never]
      ? Record<string, never>
      : { [K in keyof NonNullable<T>]: string }
    : Record<string, never>;

export interface ApiRequestInfo<P extends keyof paths, M extends ApiMethod> {
  /** Path parameters by name (`/providers/{id}` → `params.id`). */
  params: PathParams<P, M>;
  query: URLSearchParams;
  /** The JSON body the client sent. */
  body: () => Promise<ApiRequestBody<P, M>>;
  request: Request;
}

type Answer<P extends keyof paths, M extends ApiMethod> =
  | ApiBody<P, M>
  | ((info: ApiRequestInfo<P, M>) => ApiBody<P, M> | Response | Promise<ApiBody<P, M> | Response>);

export interface AnswerInit {
  /** Default 200, or 204 when the answer has no body. */
  status?: number;
}

/** `/providers/{id}` → `*\/providers/:id`: matches whatever base URL the client was given. */
const toMswPath = (path: string) => `*${path.replace(/\{([^}]+)\}/g, ':$1')}`;

const respond = (result: unknown, init: AnswerInit) => {
  if (result instanceof Response) return result;
  if (result === undefined) return new HttpResponse(null, { status: init.status ?? 204 });
  return HttpResponse.json(result as never, { status: init.status ?? 200 });
};

function handler<M extends ApiMethod>(method: M) {
  return <P extends ApiPath<M>>(path: P, answer: Answer<P, M>, init: AnswerInit = {}): HttpHandler =>
    http[method](toMswPath(path), async ({ request, params }) => {
      if (typeof answer !== 'function') return respond(answer, init);
      const resolve = answer as (info: ApiRequestInfo<P, M>) => unknown;
      const result = await resolve({
        params: params as PathParams<P, M>,
        query: new URL(request.url).searchParams,
        body: () => request.clone().json() as Promise<ApiRequestBody<P, M>>,
        request,
      });
      return respond(result, init);
    });
}

/** `mockApi.get('/categories', [category])`, or a resolver for params, bodies and errors. */
export const mockApi = {
  get: handler('get'),
  post: handler('post'),
  put: handler('put'),
  patch: handler('patch'),
  delete: handler('delete'),
};

/** An error in the API's shape (`ApiError` from contracts); `message` defaults to the code. */
export function apiError(
  status: number,
  code: string,
  extra: Partial<Omit<ApiError['error'], 'code'>> = {},
): Response {
  const body: ApiError = { error: { code, ...extra, message: extra.message ?? code } };
  return HttpResponse.json(body, { status });
}

/** The request fails as it would with no signal (fetch rejects with a TypeError). */
export const networkError = (): Response => HttpResponse.error();
