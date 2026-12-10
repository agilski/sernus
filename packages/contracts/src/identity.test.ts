import { describe, expect, it } from 'vitest';
import {
  ConfirmEmailRequest,
  CurrentSession,
  ForgotPasswordRequest,
  ResetPasswordRequest,
  IdentityErrorCode,
  AuthSession,
  LogInRequest,
  PhoneNumber,
  RefreshTokenRequest,
  ResendVerificationCodeRequest,
  SignUpRequest,
  VerifyPhoneRequest,
  VerifyPhoneResponse,
  normalizeIndonesianPhone, AdminLogInRequest, AdminPassword } from './identity.js';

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

describe('LogInRequest (CA-09)', () => {
  it('normalizes the phone the way sign-up does', () => {
    expect(LogInRequest.parse({ phone: '0812-3456-7890', password: 'secret-pass' }).phone).toBe('+6281234567890');
  });

  it('takes any non-empty password (old passwords may predate a rule change)', () => {
    expect(LogInRequest.safeParse({ phone: '081234567890', password: 'x' }).success).toBe(true);
    expect(LogInRequest.safeParse({ phone: '081234567890', password: '' }).success).toBe(false);
  });
});

const session = {
  userId: '0193b6f2-7c1e-7000-8000-000000000001',
  accessToken: 'header.payload.signature',
  accessTokenExpiresAt: '2026-12-10T03:15:00.000Z',
  refreshToken: verificationToken,
  refreshTokenExpiresAt: '2027-01-09T03:00:00.000Z',
};

describe('AuthSession', () => {
  it('carries both tokens and when each expires', () => {
    expect(AuthSession.parse(session)).toEqual(session);
  });
});

describe('VerifyPhoneResponse', () => {
  it('logs the customer in: a verified phone comes with a session', () => {
    const body = { ...session, phoneVerifiedAt: '2026-12-10T03:00:00.000Z' };
    expect(VerifyPhoneResponse.parse(body)).toEqual(body);
    expect(VerifyPhoneResponse.safeParse({ userId: session.userId, phoneVerifiedAt: body.phoneVerifiedAt }).success).toBe(false);
  });
});

describe('RefreshTokenRequest', () => {
  it('needs the refresh token', () => {
    expect(RefreshTokenRequest.safeParse({ refreshToken: verificationToken }).success).toBe(true);
    expect(RefreshTokenRequest.safeParse({ refreshToken: 'short' }).success).toBe(false);
  });
});

describe('CurrentSession (roadmap 1.3)', () => {
  it('names the account, its kind and whether the email is confirmed (Profile reminder)', () => {
    const session = { userId: '0193b6f2-7c1e-7000-8000-000000000001', kind: 'customer', emailConfirmed: false };
    expect(CurrentSession.parse(session)).toEqual(session);
    expect(CurrentSession.safeParse({ ...session, kind: 'superuser' }).success).toBe(false);
    expect(CurrentSession.parse({ ...session, kind: 'admin' }).kind).toBe('admin');
  });
});

describe('IdentityErrorCode', () => {
  it('tells a client whether to refresh or log in again', () => {
    expect(IdentityErrorCode.options).toEqual(expect.arrayContaining(['UNAUTHENTICATED', 'ACCESS_TOKEN_EXPIRED', 'SESSION_ENDED']));
  });

  it('names the email link outcomes (roadmap 1.4)', () => {
    expect(IdentityErrorCode.options).toEqual(
      expect.arrayContaining(['EMAIL_LINK_EXPIRED', 'EMAIL_ALREADY_CONFIRMED', 'EMAIL_RESEND_TOO_SOON', 'EMAIL_SEND_LIMIT']),
    );
  });
});

describe('Email links (roadmap 1.4)', () => {
  const token = 'a'.repeat(43);

  it('confirming an email takes the token from the link', () => {
    expect(ConfirmEmailRequest.parse({ token })).toEqual({ token });
    expect(ConfirmEmailRequest.safeParse({ token: 'short' }).success).toBe(false);
  });

  it('forgot password takes an email, trimmed and lower-cased', () => {
    expect(ForgotPasswordRequest.parse({ email: '  Siti@Example.COM ' })).toEqual({ email: 'siti@example.com' });
    expect(ForgotPasswordRequest.safeParse({ email: 'not-an-email' }).success).toBe(false);
  });

  it('a new password follows the sign-up rule (at least 8 characters)', () => {
    expect(ResetPasswordRequest.parse({ token, password: 'new-secret' })).toEqual({ token, password: 'new-secret' });
    expect(ResetPasswordRequest.safeParse({ token, password: 'short' }).success).toBe(false);
  });
});

describe('Sernus admin (roadmap 1.6)', () => {
  it('logs in by email, lower-cased', () => {
    expect(AdminLogInRequest.parse({ email: ' Ops@Sernus.ID ', password: 'x' }).email).toBe('ops@sernus.id');
    expect(AdminLogInRequest.safeParse({ email: 'not-an-email', password: 'x' }).success).toBe(false);
  });

  it('needs an admin password of 12 characters or more', () => {
    expect(AdminPassword.safeParse('eleven-char').success).toBe(false);
    expect(AdminPassword.safeParse('twelve-chars').success).toBe(true);
  });
});
