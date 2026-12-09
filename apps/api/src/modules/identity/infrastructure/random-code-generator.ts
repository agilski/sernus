import { randomInt } from 'node:crypto';
import type { CodeGenerator } from '../application/ports/code-generator.port.js';

/** Random 6-digit codes, or the fixed VERIFICATION_DEV_CODE where config allows one (never production). */
export const createCodeGenerator = (devCode: string | undefined): CodeGenerator => ({
  generate: () => devCode ?? randomInt(0, 1_000_000).toString().padStart(6, '0'),
});
