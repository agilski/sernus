import { describe, expect, it } from 'vitest';
import {
  PhoneNumber,
  ResendVerificationCodeRequest,
  SignUpRequest,
  VerifyPhoneRequest,
  normalizeIndonesianPhone,
} from './identity.js';

describe('normalizeIndonesianPhone', () => {
  it.each([
    ['081234567890', '+6281234567890'],
    ['+62 812-3456-7890', '+6281234567890'],
    ['6281234567890', '+6281234567890'],
    ['0812 345 678', '+62812345678'],
  ])('turns %s into %s', (raw, e164) => {
    expect(normalizeIndonesianPhone(raw)).toBe(e164);
  });

  it.each(['', '021234567', '+6221234567', '0812', '08123456789012345', '+14155550100', 'phone'])(
    'refuses %s (not an Indonesian mobile number)',
    (raw) => {
      expect(normalizeIndonesianPhone(raw)).toBeNull();
    },
  );
});

describe('PhoneNumber', () => {
  it('parses to E.164', () => {
    expect(PhoneNumber.parse('0812-3456-7890')).toBe('+6281234567890');
  });

  it('fails on a landline', () => {
    expect(PhoneNumber.safeParse('021-555-0100').success).toBe(false);
  });
});

describe('SignUpRequest', () => {
  const valid = {
    name: '  Siti Rahma ',
    phone: '081234567890',
    email: ' Siti@Example.com ',
    password: 'secret-pass',
    acceptTerms: true,
  };

  it('normalizes name, phone and email and defaults the locale to en', () => {
    expect(SignUpRequest.parse(valid)).toEqual({
      name: 'Siti Rahma',
      phone: '+6281234567890',
      email: 'siti@example.com',
      password: 'secret-pass',
      acceptTerms: true,
      locale: 'en',
    });
  });

  it('needs a password of at least 8 characters', () => {
    expect(SignUpRequest.safeParse({ ...valid, password: 'short' }).success).toBe(false);
  });

  it('needs the terms agreed', () => {
    expect(SignUpRequest.safeParse({ ...valid, acceptTerms: false }).success).toBe(false);
  });

  it('needs a valid email', () => {
    expect(SignUpRequest.safeParse({ ...valid, email: 'not-an-email' }).success).toBe(false);
  });
});

const verificationToken = 'q4dJ0n9vX2mWbT7cKpL1sYhR8eUaZ3fG6iNoQwEr5tA';

describe('VerifyPhoneRequest', () => {
  it('takes the sign-up attempt token and a 6-digit code', () => {
    expect(VerifyPhoneRequest.safeParse({ verificationToken, code: '123456' }).success).toBe(true);
    expect(VerifyPhoneRequest.safeParse({ verificationToken, code: '12345' }).success).toBe(false);
    expect(VerifyPhoneRequest.safeParse({ verificationToken, code: '12345a' }).success).toBe(false);
  });

  it('refuses a user id in place of the token (verification is bound to one sign-up attempt)', () => {
    expect(VerifyPhoneRequest.safeParse({ userId: '0193b6f2-7c1e-7000-8000-000000000001', code: '123456' }).success).toBe(false);
  });
});

describe('ResendVerificationCodeRequest', () => {
  it('lets the customer pick SMS', () => {
    expect(ResendVerificationCodeRequest.parse({ verificationToken, channel: 'sms' }).channel).toBe('sms');
    expect(ResendVerificationCodeRequest.parse({ verificationToken }).channel).toBeUndefined();
  });
});
