import { sentryOptions } from './sentry-options.js';

describe('sentryOptions', () => {
  it('turns Sentry off without a DSN', () => {
    expect(sentryOptions({ NODE_ENV: 'development' }, 'api')).toBeUndefined();
  });

  it('reports errors only, tagged with the service and release', () => {
    const options = sentryOptions({ NODE_ENV: 'production', SENTRY_DSN: 'https://k@o1.ingest.sentry.io/1', GIT_SHA: 'abc1234' }, 'worker');
    expect(options).toMatchObject({
      dsn: 'https://k@o1.ingest.sentry.io/1',
      environment: 'production',
      release: 'abc1234',
      initialScope: { tags: { service: 'worker' } },
    });
    expect(options?.tracesSampleRate).toBeUndefined();
  });

  it('collects no personal data: no user info, cookies, headers, bodies, query strings, variables, SQL or job data', () => {
    const options = sentryOptions({ NODE_ENV: 'production', SENTRY_DSN: 'https://k@o1.ingest.sentry.io/1' }, 'api');
    expect(options?.dataCollection).toEqual({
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
});
