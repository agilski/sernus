import { metricsOptions } from './metrics-options.js';

describe('metricsOptions', () => {
  it('turns metrics off without an OTLP endpoint (local runs and tests send nothing)', () => {
    expect(metricsOptions({ NODE_ENV: 'development' }, 'api')).toBeUndefined();
  });

  it('names the service, release and deployment, and exports once a minute', () => {
    const options = metricsOptions(
      { NODE_ENV: 'production', APP_ENV: 'staging', GIT_SHA: 'abc1234', OTEL_EXPORTER_OTLP_ENDPOINT: 'https://otlp.example/otlp' },
      'worker',
    );
    expect(options).toEqual({
      resourceAttributes: {
        'service.namespace': 'sernus',
        'service.name': 'worker',
        'service.version': 'abc1234',
        'deployment.environment.name': 'staging',
      },
      exportIntervalMillis: 60_000,
    });
  });

  it('falls back to NODE_ENV and a dev version', () => {
    const options = metricsOptions({ NODE_ENV: 'production', OTEL_EXPORTER_OTLP_ENDPOINT: 'https://otlp.example/otlp' }, 'api');
    expect(options?.resourceAttributes).toMatchObject({ 'service.version': 'dev', 'deployment.environment.name': 'production' });
  });
});
