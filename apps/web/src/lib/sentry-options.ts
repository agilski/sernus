import type { Breadcrumb, BrowserOptions, ErrorEvent } from '@sentry/nextjs';

/**
 * Sentry for the web app, browser and server alike: errors only (tracing comes with OpenTelemetry
 * at the end of development), and nothing personal, as in the API (decided 2026-12-08): no request
 * data, no user (owner decided 2026-12-24), no console output, no query strings (search text, links).
 * No DSN, no Sentry: local runs and tests send nothing.
 */
export interface WebSentrySettings {
  dsn: string | undefined;
  environment: string;
  runtime: 'browser' | 'nodejs' | 'edge';
}

/** `https://host/path?query#hash` → `https://host/path`; relative paths too. */
export const withoutQuery = (url: string): string => url.replace(/[?#].*$/, '');

const URL_KEYS = ['url', 'from', 'to'] as const;
/** Fields some SDK request breadcrumbs add next to the URL. */
const QUERY_KEYS = ['http.query', 'http.fragment'] as const;

export const scrubBreadcrumb = (crumb: Breadcrumb): Breadcrumb | null => {
  if (crumb.category === 'console') return null;
  if (!crumb.data) return crumb;
  const data = { ...crumb.data };
  for (const key of URL_KEYS) if (typeof data[key] === 'string') data[key] = withoutQuery(data[key]);
  for (const key of QUERY_KEYS) delete data[key];
  return { ...crumb, data };
};

/**
 * Also scrubs the breadcrumbs already on the event and the Next.js request path (Sentry filters that
 * one too; this keeps the rule in one place).
 */
export const scrubEvent = (event: ErrorEvent): ErrorEvent => {
  const rest = { ...event };
  delete rest.user;
  if (rest.breadcrumbs) rest.breadcrumbs = rest.breadcrumbs.map(scrubBreadcrumb).filter((crumb) => crumb !== null);
  const nextjs = rest.contexts?.nextjs;
  if (nextjs && typeof nextjs.request_path === 'string') {
    rest.contexts = { ...rest.contexts, nextjs: { ...nextjs, request_path: withoutQuery(nextjs.request_path) } };
  }
  if (!rest.request) return rest;
  return { ...rest, request: rest.request.url ? { url: withoutQuery(rest.request.url) } : {} };
};

export function sentryOptions({ dsn, environment, runtime }: WebSentrySettings): BrowserOptions | undefined {
  if (!dsn) return undefined;
  return {
    dsn,
    environment,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      databaseQueryData: false,
      queues: false,
    },
    beforeBreadcrumb: scrubBreadcrumb,
    beforeSend: scrubEvent,
    initialScope: { tags: { service: 'web', runtime } },
  };
}
