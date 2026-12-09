import { z } from 'zod';

/** Environment variables, validated at startup. See .env.example. */
export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  CORS_ORIGINS: z.string().default('http://localhost:3001'),

  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().default(30),

  // Railway Buckets (S3-compatible, private)
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),

  // Firebase Cloud Messaging (service account JSON, base64-encoded)
  FIREBASE_SERVICE_ACCOUNT_B64: z.string().optional(),

  SENTRY_DSN: z.string().optional(),

  // Worker: how often the outbox relay looks for unpublished events. 0 turns polling off (e2e tests).
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().nonnegative().default(1000),

  // Release id in logs and Sentry. Railway sets RAILWAY_GIT_COMMIT_SHA; copy it here.
  GIT_SHA: z.string().optional(),
});

export type Env = z.infer<typeof EnvSchema>;

/** `KEY=` with no value (as in .env.example) means unset, so defaults and `.optional()` apply. */
const dropEmpty = (raw: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== ''));

export const validateEnv = (raw: Record<string, unknown>): Env => {
  const parsed = EnvSchema.safeParse(dropEmpty(raw));
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
};
