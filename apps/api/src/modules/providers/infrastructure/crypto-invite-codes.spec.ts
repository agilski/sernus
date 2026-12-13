import { randomBytes } from 'node:crypto';
import { INVITE_CODE_ALPHABET, InviteCode, InviteLinkToken } from '@sernus/contracts';
import { describe, expect, it } from 'vitest';
import { CryptoInviteCodes } from './crypto-invite-codes.js';

const key = randomBytes(32).toString('base64');

describe('CryptoInviteCodes', () => {
  const codes = new CryptoInviteCodes(key);

  it('makes valid 6-character codes from the alphabet, different each time', () => {
    const made = Array.from({ length: 200 }, () => codes.generate());
    for (const code of made) expect(InviteCode.parse(code)).toBe(code);
    expect(new Set(made).size).toBeGreaterThan(195);
    expect(new Set(made.join('')).size).toBeGreaterThan(INVITE_CODE_ALPHABET.length - 4);
  });

  it('makes 128-bit link tokens: 22 base64url characters, different each time', () => {
    const made = Array.from({ length: 200 }, () => codes.generateLinkToken());
    for (const token of made) expect(InviteLinkToken.parse(token)).toBe(token);
    expect(new Set(made).size).toBe(200);
    expect(Buffer.from(made[0]!, 'base64url')).toHaveLength(16);
  });

  it('hashes with the key: same code same hash, another key another hash, never the code', () => {
    expect(codes.hash('K7M2QX')).toBe(codes.hash('K7M2QX'));
    expect(codes.hash('K7M2QX')).not.toBe(codes.hash('K7M2QY'));
    expect(new CryptoInviteCodes(randomBytes(32).toString('base64')).hash('K7M2QX')).not.toBe(codes.hash('K7M2QX'));
    expect(codes.hash('K7M2QX')).not.toContain('K7M2QX');
  });

  it('seals and opens; a sealed copy shows nothing, differs each time, and can’t be altered or opened with another key', () => {
    const sealed = codes.seal('K7M2QX');
    expect(sealed).not.toContain('K7M2QX');
    expect(codes.seal('K7M2QX')).not.toBe(sealed);
    expect(codes.open(sealed)).toBe('K7M2QX');
    const [v, iv, data, tag] = sealed.split('.');
    // Change the second-to-last character to one it isn't (picking by the last one let it stay the same 1 in 64 runs).
    const flipped = `${v}.${iv}.${data!.slice(0, -2)}${data!.at(-2) === 'A' ? 'B' : 'A'}${data!.slice(-1)}.${tag}`;
    expect(flipped).not.toBe(sealed);
    expect(() => codes.open(flipped)).toThrow();
    expect(() => new CryptoInviteCodes(randomBytes(32).toString('base64')).open(sealed)).toThrow();
  });

  it('needs a 32-byte key', () => {
    expect(() => new CryptoInviteCodes(randomBytes(16).toString('base64'))).toThrow(/32 bytes/);
  });
});
