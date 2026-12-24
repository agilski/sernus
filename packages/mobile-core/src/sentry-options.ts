/**
 * Sentry for both Expo apps (pass the result to `Sentry.init` from `@sentry/react-native`): errors and
 * crashes only, nothing personal, as in the API and the web (decided 2026-12-08): no default PII, no
 * screenshots, view hierarchy or accessibility ids, no replay, no console output, no query strings and
 * no user (owner decided 2026-12-24). No DSN, no Sentry: development and tests send nothing.
 * Typed structurally so this package needs no Sentry dependency.
 */

export interface MobileSentrySettings {
  dsn: string | undefined;
  environment: string;
  app: 'mobile-customer' | 'mobile-provider';
}

interface Crumb {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
}

interface ScrubbableEvent {
  user?: unknown;
  request?: { url?: string };
  breadcrumbs?: Crumb[];
}

/** `https://host/path?query#hash` → `https://host/path`; route names too. */
const withoutQuery = (url: string): string => url.replace(/[?#].*$/, '');
const URL_KEYS = ['url', 'from', 'to'] as const;
/** Fields some SDK request breadcrumbs add next to the URL. */
const QUERY_KEYS = ['http.query', 'http.fragment'] as const;

export function scrubBreadcrumb<B extends Crumb>(crumb: B): B | null {
  if (crumb.category === 'console') return null;
  if (!crumb.data) return crumb;
  const data = { ...crumb.data };
  for (const key of URL_KEYS) {
    const value = data[key];
    if (typeof value === 'string') data[key] = withoutQuery(value);
  }
  for (const key of QUERY_KEYS) delete data[key];
  return { ...crumb, data };
}

/** Also scrubs the breadcrumbs already on the event: native ones merged in never went through `beforeBreadcrumb`. */
export function scrubEvent<E extends object>(event: E): E {
  const rest: E & ScrubbableEvent = { ...event };
  delete rest.user;
  if (rest.breadcrumbs) rest.breadcrumbs = rest.breadcrumbs.map(scrubBreadcrumb).filter((crumb) => crumb !== null);
  if (!rest.request) return rest;
  return { ...rest, request: rest.request.url ? { url: withoutQuery(rest.request.url) } : {} };
}

export function sentryOptions({ dsn, environment, app }: MobileSentrySettings) {
  if (!dsn) return undefined;
  return {
    dsn,
    environment,
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    reportAccessibilityIdentifier: false,
    enableCaptureFailedRequests: false,
    // iOS records its own request breadcrumbs; on a native crash they never reach the JS scrubbers.
    enableNetworkBreadcrumbs: false,
    enableAutoPerformanceTracing: false,
    enableUserInteractionTracing: false,
    enableLogs: false,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    tracesSampleRate: undefined,
    beforeBreadcrumb: scrubBreadcrumb,
    beforeSend: scrubEvent,
    initialScope: { tags: { service: app } },
  };
}
