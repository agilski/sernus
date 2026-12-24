import type { Breadcrumb, ErrorEvent } from '@sentry/nextjs';
import { describe, expect, it } from 'vitest';
import { sentryOptions } from './sentry-options';

const options = (runtime: 'browser' | 'nodejs' | 'edge' = 'browser') =>
  sentryOptions({ dsn: 'https://key@o1.ingest.sentry.io/2', environment: 'staging', runtime })!;

describe('sentryOptions (web)', () => {
  it('sends nothing without a DSN (local runs and tests)', () => {
    expect(sentryOptions({ dsn: undefined, environment: 'development', runtime: 'browser' })).toBeUndefined();
    expect(sentryOptions({ dsn: '', environment: 'development', runtime: 'browser' })).toBeUndefined();
  });

  it('reports errors only, to the environment, tagged with the service and runtime', () => {
    const o = options('nodejs');

    expect(o.dsn).toBe('https://key@o1.ingest.sentry.io/2');
    expect(o.environment).toBe('staging');
    expect(o.tracesSampleRate).toBeUndefined();
    expect(o.initialScope).toEqual({ tags: { service: 'web', runtime: 'nodejs' } });
  });

  it('collects no request or personal data (ids only, as in the API)', () => {
    expect(options().dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      databaseQueryData: false,
      queues: false,
    });
  });

  it('drops console breadcrumbs, which can hold anything', () => {
    const crumb: Breadcrumb = { category: 'console', message: 'Ayu +62811' };

    expect(options().beforeBreadcrumb?.(crumb)).toBeNull();
  });

  it('keeps the path of requests and page changes but not their query (search text, links)', () => {
    const fetchCrumb = options().beforeBreadcrumb?.({ category: 'fetch', data: { url: 'https://api.sernus.id/providers?q=Ayu&page=2#x', status_code: 200 } });
    const nav = options().beforeBreadcrumb?.({ category: 'navigation', data: { from: '/en/providers?q=Ayu', to: '/en/providers/1?ref=x' } });

    expect(fetchCrumb?.data).toEqual({ url: 'https://api.sernus.id/providers', status_code: 200 });
    expect(nav?.data).toEqual({ from: '/en/providers', to: '/en/providers/1' });
  });

  it('strips the request query, cookies, headers and any user from an error before it is sent', () => {
    const event = {
      request: { url: 'https://sernus.id/en/providers?q=Ayu', query_string: 'q=Ayu', cookies: { a: 'b' }, headers: { cookie: 'a=b' }, data: '{}' },
      user: { id: 'u1', ip_address: '1.2.3.4' },
    } as unknown as ErrorEvent;

    const sent = options().beforeSend?.(event, {}) as ErrorEvent;

    expect(sent.request).toEqual({ url: 'https://sernus.id/en/providers' });
    expect(sent.user).toBeUndefined();
  });

  it('removes the query and fragment fields some request breadcrumbs carry', () => {
    const crumb = options().beforeBreadcrumb?.({ category: 'http', data: { url: 'https://api.sernus.id/a?q=Ayu', 'http.query': 'q=Ayu', 'http.fragment': 'x', status_code: 200 } });

    expect(crumb?.data).toEqual({ url: 'https://api.sernus.id/a', status_code: 200 });
  });

  it('scrubs breadcrumbs already on an event and the query of the Next.js request path', () => {
    const event = {
      breadcrumbs: [
        { category: 'console', message: 'Ayu +62811' },
        { category: 'fetch', data: { url: '/api/providers?q=Ayu', 'http.query': 'q=Ayu' } },
      ],
      contexts: { nextjs: { request_path: '/en/providers?q=Ayu#x', router_kind: 'App Router' } },
    } as unknown as ErrorEvent;

    const sent = options().beforeSend?.(event, {}) as ErrorEvent;

    expect(sent.breadcrumbs).toEqual([{ category: 'fetch', data: { url: '/api/providers' } }]);
    expect(sent.contexts).toEqual({ nextjs: { request_path: '/en/providers', router_kind: 'App Router' } });
  });
});
