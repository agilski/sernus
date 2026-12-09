import { pino, type LoggerOptions } from 'pino';
import type { Env } from '../../../config/env.js';

export type ServiceName = 'api' | 'worker';

/** Fields whose values never reach a log line (architecture.md → Logging and monitoring → Privacy). */
const SENSITIVE_FIELDS = [
  'phone',
  'email',
  'name',
  'fullName',
  'address',
  'password',
  'passwordHash',
  'verificationCode',
  'otp',
  'token',
  'accessToken',
  'refreshToken',
  'authorization',
  'cookie',
  'accountNo',
  'accountName',
  'bank',
  'qris',
  'ktp',
  'body',
  'lat',
  'lng',
  'accuracy',
];

/** Each sensitive field at the top level and up to three levels deep (`*.phone`, `*.*.phone`, …). */
export const REDACTED_PATHS = [
  // A top-level `code` is a verification code; nested `code` is kept for error codes (P2002, ECONNREFUSED).
  'code',
  ...SENSITIVE_FIELDS.flatMap((field) => [field, `*.${field}`, `*.*.${field}`, `*.*.*.${field}`]),
];

/**
 * pino options shared by the API (through nestjs-pino) and the worker: one JSON line per
 * event with `time`, `level`, `msg`, `service`, `env`, `version`, personal data redacted.
 * Pretty output in development only.
 */
export const buildPinoOptions = (
  env: Pick<Env, 'NODE_ENV' | 'GIT_SHA'> & Partial<Pick<Env, 'APP_ENV'>>,
  service: ServiceName,
): LoggerOptions => ({
  level: env.NODE_ENV === 'production' ? 'info' : env.NODE_ENV === 'test' ? 'silent' : 'debug',
  base: { service, env: env.APP_ENV ?? env.NODE_ENV, version: env.GIT_SHA ?? 'dev' },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: { level: (label) => ({ level: label }) },
  redact: { paths: REDACTED_PATHS, censor: '[redacted]' },
  ...(env.NODE_ENV === 'development'
    ? { transport: { target: 'pino-pretty', options: { singleLine: true, translateTime: 'SYS:HH:MM:ss.l' } } }
    : {}),
});
