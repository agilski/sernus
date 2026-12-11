import { validateEnv } from './env.js';

describe('validateEnv', () => {
  const base = {
    DATABASE_URL: 'postgresql://sernus:sernus@localhost:5432/sernus',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'x'.repeat(32),
    INVITE_CODE_KEY: Buffer.alloc(32, 7).toString('base64'),
  };

  it('applies defaults to a minimal environment', () => {
    const env = validateEnv(base);
    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe('development');
  });

  it('treats empty values (as in .env.example) as unset', () => {
    const env = validateEnv({ ...base, S3_ENDPOINT: '', SENTRY_DSN: '', PORT: '' });
    expect(env.S3_ENDPOINT).toBeUndefined();
    expect(env.SENTRY_DSN).toBeUndefined();
    expect(env.PORT).toBe(3000);
  });

  it('names the deployment with APP_ENV (staging and production both run NODE_ENV=production)', () => {
    expect(validateEnv({ ...base, APP_ENV: 'staging' }).APP_ENV).toBe('staging');
    expect(validateEnv({ ...base, APP_ENV: '' }).APP_ENV).toBeUndefined();
  });

  it("falls back to Railway's environment name and commit SHA", () => {
    const env = validateEnv({ ...base, RAILWAY_ENVIRONMENT_NAME: 'staging', RAILWAY_GIT_COMMIT_SHA: 'abc1234' });
    expect(env.APP_ENV).toBe('staging');
    expect(env.GIT_SHA).toBe('abc1234');
    expect(validateEnv({ ...base, APP_ENV: 'local', RAILWAY_ENVIRONMENT_NAME: 'staging' }).APP_ENV).toBe('local');
  });

  it('takes an optional OTLP endpoint for metrics, which must be a URL', () => {
    expect(validateEnv({ ...base, OTEL_EXPORTER_OTLP_ENDPOINT: '' }).OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
    expect(() => validateEnv({ ...base, OTEL_EXPORTER_OTLP_ENDPOINT: 'not a url' })).toThrow(/Invalid environment/);
  });

  it('takes a fixed 6-digit verification code for development and staging only', () => {
    expect(validateEnv({ ...base, VERIFICATION_DEV_CODE: '246810', APP_ENV: 'staging' }).VERIFICATION_DEV_CODE).toBe('246810');
    expect(() => validateEnv({ ...base, VERIFICATION_DEV_CODE: '2468' })).toThrow(/Invalid environment/);
    expect(() => validateEnv({ ...base, VERIFICATION_DEV_CODE: '246810', APP_ENV: 'production' })).toThrow(/VERIFICATION_DEV_CODE/);
    expect(() => validateEnv({ ...base, VERIFICATION_DEV_CODE: '246810', NODE_ENV: 'production' })).toThrow(/VERIFICATION_DEV_CODE/);
  });

  it('rejects a short JWT secret', () => {
    expect(() => validateEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/Invalid environment/);
    expect(() => validateEnv({ ...base, INVITE_CODE_KEY: Buffer.alloc(16).toString('base64') })).toThrow(/INVITE_CODE_KEY/);
    expect(() => validateEnv({ ...base, INVITE_CODE_KEY: undefined })).toThrow(/INVITE_CODE_KEY/);
  });
});
