import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomInt } from 'node:crypto';
import { INVITE_CODE_ALPHABET, INVITE_CODE_LENGTH } from '@sernus/contracts';
import type { InviteCodes } from '../application/ports/invite-codes.port.js';

const derive = (key: Buffer, label: string) => Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), `sernus:${label}`, 32));
const b64 = (b: Buffer) => b.toString('base64url');

/**
 * Invite codes from `crypto.randomInt` (uniform over the 32-letter alphabet) and link tokens from
 * `crypto.randomBytes`. Two keys derived from INVITE_CODE_KEY (HKDF): one for the lookup hash
 * (HMAC-SHA256, for codes and tokens alike; they live in separate columns), one to seal them
 * (AES-256-GCM, a fresh IV each time) so a pending invite can be copied again. Rotating the key
 * makes pending invites unusable: send them again.
 */
export class CryptoInviteCodes implements InviteCodes {
  readonly #hashKey: Buffer;
  readonly #sealKey: Buffer;

  constructor(keyBase64: string) {
    const key = Buffer.from(keyBase64, 'base64');
    if (key.length !== 32) throw new Error('INVITE_CODE_KEY must be 32 bytes, base64-encoded');
    this.#hashKey = derive(key, 'invite-code-hash');
    this.#sealKey = derive(key, 'invite-code-seal');
  }

  generate(): string {
    return Array.from({ length: INVITE_CODE_LENGTH }, () => INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)]).join('');
  }

  /** 16 random bytes: 22 base64url characters. */
  generateLinkToken(): string {
    return randomBytes(16).toString('base64url');
  }

  hash(code: string): string {
    return createHmac('sha256', this.#hashKey).update(code).digest('base64url');
  }

  seal(code: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.#sealKey, iv);
    const data = Buffer.concat([cipher.update(code, 'utf8'), cipher.final()]);
    return ['v1', b64(iv), b64(data), b64(cipher.getAuthTag())].join('.');
  }

  open(sealed: string): string {
    const [version, iv, data, tag] = sealed.split('.');
    if (version !== 'v1' || !iv || !data || !tag) throw new Error('Not a sealed invite code');
    const decipher = createDecipheriv('aes-256-gcm', this.#sealKey, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  }
}
