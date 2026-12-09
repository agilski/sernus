import type { RuleViolationError } from '../../../shared/domain/errors.js';
import { aVerificationCode } from '../../../../test/builders/verification-code.builder.js';
import { assertCanSendCode, VerificationCode } from './verification-code.js';

const T0 = new Date('2026-12-10T03:00:00.000Z');
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

const failure = (result: ReturnType<VerificationCode['attempt']>) =>
  result.ok ? undefined : { code: result.error.code, details: result.error.details };

describe('VerificationCode.issue', () => {
  it('lasts 10 minutes and never stores the code itself', () => {
    const code = aVerificationCode().withCode('907153').issuedAt(T0).build();
    const props = code.props();
    expect(props.expiresAt).toEqual(at(10));
    expect(props.attempts).toBe(0);
    expect(JSON.stringify(props)).not.toContain('907153');
  });

  it('refuses anything but 6 digits', () => {
    expect(() => aVerificationCode().withCode('12345').build()).toThrow();
  });
});

describe('VerificationCode.attempt', () => {
  it('accepts the right code once (and only once)', () => {
    const code = aVerificationCode().withCode('123456').issuedAt(T0).build();
    expect(code.attempt('123456', at(1))).toEqual({ ok: true });
    expect(code.props().consumedAt).toEqual(at(1));
    expect(failure(code.attempt('123456', at(2)))?.code).toBe('VERIFICATION_CODE_EXPIRED');
  });

  it('refuses a wrong code and says how many tries are left (CA-05)', () => {
    const code = aVerificationCode().withCode('123456').issuedAt(T0).build();
    expect(failure(code.attempt('000000', at(1)))).toEqual({ code: 'VERIFICATION_CODE_INVALID', details: { attemptsLeft: 4 } });
    expect(code.props().attempts).toBe(1);
  });

  it('refuses a code older than 10 minutes (CA-06)', () => {
    const code = aVerificationCode().withCode('123456').issuedAt(T0).build();
    expect(failure(code.attempt('123456', at(10)))?.code).toBe('VERIFICATION_CODE_EXPIRED');
  });

  it('pauses for 15 minutes after 5 wrong codes, even for the right code (CA-07)', () => {
    const code = aVerificationCode().withCode('123456').issuedAt(T0).build();
    for (let i = 0; i < 4; i++) code.attempt('000000', at(1));
    expect(failure(code.attempt('000000', at(1)))).toEqual({
      code: 'VERIFICATION_LOCKED',
      details: { retryAt: at(16).toISOString() },
    });
    expect(failure(code.attempt('123456', at(2)))?.code).toBe('VERIFICATION_LOCKED');
  });

  it('after the pause the old code is dead: ask for a new one', () => {
    const code = aVerificationCode().withCode('123456').issuedAt(T0).build();
    for (let i = 0; i < 5; i++) code.attempt('000000', at(1));
    expect(failure(code.attempt('123456', at(17)))?.code).toBe('VERIFICATION_CODE_EXPIRED');
  });
});

describe('assertCanSendCode (codes cost money: Rp350–440 each)', () => {
  const sent = (minutesAgoFromT0: number) => aVerificationCode().issuedAt(at(minutesAgoFromT0)).build();
  const ruleError = (fn: () => void) => {
    try {
      fn();
    } catch (error) {
      return { code: (error as RuleViolationError).code, details: (error as RuleViolationError).details };
    }
    return undefined;
  };

  it('allows the first code', () => {
    expect(() => assertCanSendCode([], T0)).not.toThrow();
  });

  it('waits 60 seconds between codes', () => {
    expect(ruleError(() => assertCanSendCode([sent(0)], at(0.5)))).toEqual({
      code: 'VERIFICATION_RESEND_TOO_SOON',
      details: { retryAt: at(1).toISOString() },
    });
    expect(() => assertCanSendCode([sent(0)], at(1))).not.toThrow();
  });

  it('sends at most 5 codes an hour', () => {
    const recent = [sent(40), sent(30), sent(20), sent(10), sent(0)];
    expect(ruleError(() => assertCanSendCode(recent, at(50)))).toEqual({
      code: 'VERIFICATION_SEND_LIMIT',
      details: { retryAt: at(60).toISOString() },
    });
    expect(() => assertCanSendCode(recent, at(61))).not.toThrow();
  });

  it('sends nothing while paused after 5 wrong codes', () => {
    const locked = sent(0);
    for (let i = 0; i < 5; i++) locked.attempt('000000', at(1));
    expect(ruleError(() => assertCanSendCode([locked], at(5)))?.code).toBe('VERIFICATION_LOCKED');
    expect(() => assertCanSendCode([locked], at(16))).not.toThrow();
  });
});

describe('VerificationCode.loaded (guards concurrent attempts)', () => {
  it('is null for a code just issued: it is inserted, not updated', () => {
    const code = VerificationCode.issue({
      id: '0193b6f2-7c1e-7000-8000-00000000c001',
      userId: '0193b6f2-7c1e-7000-8000-00000000a001',
      purpose: 'sign_up',
      phone: '+6281234567890',
      channel: 'whatsapp',
      code: '907153',
      now: T0,
    });
    expect(code.loaded).toBeNull();
  });

  it('keeps the state it was read with, so a save can refuse when another request changed it first', () => {
    const code = VerificationCode.restore(aVerificationCode().withCode('907153').issuedAt(T0).build().props());
    code.attempt('000000', at(1));
    code.attempt('907153', at(2));
    expect(code.loaded).toEqual({ attempts: 0, consumedAt: null });
    expect(code.props()).toMatchObject({ attempts: 1, consumedAt: at(2) });
  });
});
