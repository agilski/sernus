import { z } from 'zod';

/** Environment variables, validated at startup. See .env.example. */
export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Deployment name in logs, Sentry and metrics (staging and production both run NODE_ENV=production).
  // Unset: Railway's RAILWAY_ENVIRONMENT_NAME, then NODE_ENV.
  APP_ENV: z.string().optional(),
  PORT: z.coerce.number().int().default(3000),
  CORS_ORIGINS: z.string().default('http://localhost:3001'),
  // Base URL of the web app that email links open (customer pages; staff under /provider).
  WEB_APP_URL: z.url().default('http://localhost:3001'),
  // Header the hosting edge sets to the client's IP, used for per-IP rate limits. Railway: x-real-ip.
  // Unset (local, CI): the connection address.
  CLIENT_IP_HEADER: z.string().optional(),

  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),

  JWT_ACCESS_SECRET: z.string().min(32),
  // Seals and hashes invite codes (32 bytes, base64: `openssl rand -base64 32`). Rotating it
  // makes pending invites unusable (send them again).
  INVITE_CODE_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'INVITE_CODE_KEY must be 32 bytes, base64-encoded'),
  // Access tokens are short; sessions last 30 days after their last refresh (domain/session.ts).
  JWT_ACCESS_TTL: z.string().default('15m'),

  // Railway Buckets (S3-compatible, private)
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  // MinIO (local, CI): true. Railway Buckets: false (virtual-hosted URLs), unless the bucket's
  // Credentials tab says path style.
  S3_FORCE_PATH_STYLE: z.stringbool().default(false),

  // Firebase Cloud Messaging (service account JSON, base64-encoded)
  FIREBASE_SERVICE_ACCOUNT_B64: z.string().optional(),

  SENTRY_DSN: z.string().optional(),

  // Grafana Cloud metrics over OTLP. Unset: no metrics are sent. The OpenTelemetry exporter also
  // reads OTEL_EXPORTER_OTLP_HEADERS (the auth header, never logged) and OTEL_EXPORTER_OTLP_PROTOCOL.
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),

  // Worker: how often the outbox relay looks for unpublished events. 0 turns polling off (e2e tests).
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().nonnegative().default(1000),

  // Development and staging only (refused in production): every verification code is this one,
  // so sign-up works before a WhatsApp/SMS provider is chosen.
  VERIFICATION_DEV_CODE: z.string().regex(/^\d{6}$/).optional(),

  // Sernus's admin fee is waived during the early launch; each booking keeps the value from its Submit.
  ADMIN_FEE_WAIVED: z.stringbool().default(true),

  // Sernus's bank account on due admin fee statements (13.2). Unset: statements show no transfer details.
  SERNUS_BANK_NAME: z.string().trim().min(1).optional(),
  SERNUS_BANK_ACCOUNT_NUMBER: z.string().trim().regex(/^\d{5,20}$/).optional(),
  SERNUS_BANK_ACCOUNT_HOLDER: z.string().trim().min(1).optional(),

  // Release id in logs, Sentry and metrics. Unset: Railway's RAILWAY_GIT_COMMIT_SHA.
  GIT_SHA: z.string().optional(),
}).refine((env) => !(env.VERIFICATION_DEV_CODE && (env.APP_ENV ?? env.NODE_ENV) === 'production'), {
  path: ['VERIFICATION_DEV_CODE'],
  message: 'VERIFICATION_DEV_CODE is not allowed in production',
});

export type Env = z.infer<typeof EnvSchema>;

/**
 * `KEY=` with no value (as in .env.example) means unset, so defaults and `.optional()` apply.
 * On Railway, APP_ENV and GIT_SHA default to the environment name and commit it sets.
 */
export const normalizeEnv = (raw: Record<string, unknown>): Record<string, unknown> => {
  const set = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== ''));
  return {
    ...set,
    APP_ENV: set.APP_ENV ?? set.RAILWAY_ENVIRONMENT_NAME,
    GIT_SHA: set.GIT_SHA ?? set.RAILWAY_GIT_COMMIT_SHA,
  };
};

export const validateEnv = (raw: Record<string, unknown>): Env => {
  const parsed = EnvSchema.safeParse(normalizeEnv(raw));
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
};
