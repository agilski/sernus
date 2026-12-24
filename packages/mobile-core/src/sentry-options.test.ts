import { describe, expect, it } from 'vitest';
import { scrubBreadcrumb, scrubEvent, sentryOptions } from './sentry-options.js';

const options = () => sentryOptions({ dsn: 'https://key@o1.ingest.sentry.io/3', environment: 'staging', app: 'mobile-provider' })!;

describe('sentryOptions (mobile)', () => {
  it('sends nothing without a DSN (development and tests)', () => {
    expect(sentryOptions({ dsn: undefined, environment: 'development', app: 'mobile-customer' })).toBeUndefined();
    expect(sentryOptions({ dsn: '', environment: 'development', app: 'mobile-customer' })).toBeUndefined();
  });

  it('reports errors and crashes only, to the environment, tagged with the app', () => {
    const o = options();

    expect(o).toMatchObject({
      dsn: 'https://key@o1.ingest.sentry.io/3',
      environment: 'staging',
      enableAutoPerformanceTracing: false,
      enableUserInteractionTracing: false,
      enableLogs: false,
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 0,
      initialScope: { tags: { service: 'mobile-provider' } },
    });
    expect(o.tracesSampleRate).toBeUndefined();
  });

  it('sends nothing personal: no default PII, screenshots, view hierarchy or accessibility ids', () => {
    expect(options()).toMatchObject({
      sendDefaultPii: false,
      attachScreenshot: false,
      attachViewHierarchy: false,
      reportAccessibilityIdentifier: false,
      enableCaptureFailedRequests: false,
    });
  });

  it('drops console breadcrumbs and strips the query from request URLs', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'Ayu +62811' })).toBeNull();
    expect(scrubBreadcrumb({ category: 'xhr', data: { url: 'https://api.sernus.id/providers?q=Ayu', method: 'GET' } })?.data).toEqual({
      url: 'https://api.sernus.id/providers',
      method: 'GET',
    });
    expect(scrubBreadcrumb({ category: 'navigation', data: { from: 'booking/[id]', to: 'chat?thread=1' } })?.data).toEqual({ from: 'booking/[id]', to: 'chat' });
    expect(scrubBreadcrumb({ category: 'touch', message: 'Pressable' })).toEqual({ category: 'touch', message: 'Pressable' });
  });

  it('hands those scrubbers to Sentry', () => {
    expect(options().beforeBreadcrumb).toBe(scrubBreadcrumb);
    expect(options().beforeSend).toBe(scrubEvent);
  });

  it('strips any user and the request query from an error before it is sent', () => {
    const event = { user: { id: 'u1' }, request: { url: 'https://api.sernus.id/user?x=1', headers: { a: 'b' } }, message: 'boom' };

    expect(scrubEvent(event)).toEqual({ request: { url: 'https://api.sernus.id/user' }, message: 'boom' });
    expect(scrubEvent({ message: 'boom' })).toEqual({ message: 'boom' });
  });
});
