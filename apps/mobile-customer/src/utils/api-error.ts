import { ApiError } from '@sernus/contracts';

type Issue = { path: string; message: string };

/** A refused API call: the code from the API's error body (`LOG_IN_LOCKED`, …), which screens translate. */
export class ApiRequestError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly details: Record<string, unknown> = {},
    readonly issues: Issue[] = [],
  ) {
    super(code);
    this.name = 'ApiRequestError';
  }
}

type Result<T> = { data?: T; error?: unknown; response: Response };

/** The data of an `api` call, or an `ApiRequestError` with the API's code (`UNKNOWN` without one). */
export function unwrap<T>({ data, error, response }: Result<T>): T {
  if (error === undefined) return data as T;
  const parsed = ApiError.safeParse(error);
  if (!parsed.success) throw new ApiRequestError('UNKNOWN', response.status);
  const { code, details, issues } = parsed.data.error;
  throw new ApiRequestError(code, response.status, details, issues);
}
