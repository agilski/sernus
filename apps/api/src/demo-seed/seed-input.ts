import { Password, PhoneNumber } from '@sernus/contracts';
import { z } from 'zod';
import { normalizeEnv } from '../config/env.js';

/** The sample providers the demo seed makes (see demo-providers.ts). */
export const DEMO_PROVIDER_KEYS = ['ac', 'massage'] as const;
export type DemoProviderKey = (typeof DEMO_PROVIDER_KEYS)[number];

const OwnerLogin = z.object({ phone: PhoneNumber, password: Password.min(16) });
export type OwnerLogin = z.infer<typeof OwnerLogin>;
const SeedInput = z.object({ ac: OwnerLogin, massage: OwnerLogin });
export type SeedInput = z.infer<typeof SeedInput>;

/**
 * Why the demo seed must not run here, or null when it may. It needs the fixed verification code
 * (development and staging only; config refuses it in production), and never runs in production.
 */
export function seedRefusal(raw: Record<string, string | undefined>): string | null {
  // The same reading as config: on Railway APP_ENV comes from the environment's name (NODE_ENV is production everywhere).
  const env = normalizeEnv(raw) as Record<string, string | undefined>;
  if ((env.APP_ENV ?? env.NODE_ENV) === 'production') return 'The demo seed never runs in production';
  if (!env.VERIFICATION_DEV_CODE) return 'The demo seed needs VERIFICATION_DEV_CODE (development and staging only)';
  return null;
}

/** The Owner logins, one JSON line on stdin. Errors never repeat what was sent: it holds passwords. */
export function parseSeedInput(raw: string): SeedInput {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error('Owner logins: expected one JSON line');
  }
  const parsed = SeedInput.safeParse(json);
  if (!parsed.success) {
    const where = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))].join(', ');
    throw new Error(`Owner logins: missing or invalid ${where}`);
  }
  return parsed.data;
}

/**
 * The logins' JSON: the DEMO_SEED_OWNERS variable when set (on Railway: `railway ssh` forwards no stdin,
 * so it's set with `railway variable set --stdin` and deleted after the run), else one line from stdin.
 */
export async function ownerLoginsText(env: Record<string, string | undefined>, readLine: () => Promise<string>): Promise<string> {
  const fromEnv = env.DEMO_SEED_OWNERS?.trim();
  return fromEnv ? fromEnv : (await readLine()).trim();
}
