import { validateEnv } from './env.js';

describe('validateEnv', () => {
  const base = {
    DATABASE_URL: 'postgresql://sernus:sernus@localhost:5432/sernus',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'x'.repeat(32),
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

  it('rejects a short JWT secret', () => {
    expect(() => validateEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/Invalid environment/);
  });
});
