import { Writable } from 'node:stream';
import { pino } from 'pino';
import { buildPinoOptions, REDACTED_PATHS } from './logger-options.js';

const capture = () => {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, done) {
      lines.push(JSON.parse(chunk.toString()));
      done();
    },
  });
  return { lines, stream };
};

const env = { NODE_ENV: 'production', GIT_SHA: 'abc1234' } as const;

describe('buildPinoOptions', () => {
  it('writes the fixed base fields: service, env, version', () => {
    const { lines, stream } = capture();
    pino(buildPinoOptions(env, 'api'), stream).info({ event: 'booking.confirmed' }, 'confirmed');
    expect(lines[0]).toMatchObject({
      service: 'api',
      env: 'production',
      version: 'abc1234',
      event: 'booking.confirmed',
      msg: 'confirmed',
      level: 'info',
    });
  });

  it('writes APP_ENV as env when it is set', () => {
    const { lines, stream } = capture();
    pino(buildPinoOptions({ ...env, APP_ENV: 'staging' }, 'api'), stream).info('x');
    expect(lines[0]?.env).toBe('staging');
  });

  it('writes the time as ISO 8601 UTC', () => {
    const { lines, stream } = capture();
    pino(buildPinoOptions(env, 'worker'), stream).info('x');
    expect(lines[0]?.time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('removes personal data, secrets and location wherever they appear', () => {
    const { lines, stream } = capture();
    pino(buildPinoOptions(env, 'api'), stream).info(
      {
        phone: '+6281234567890',
        email: 'a@b.id',
        name: 'Rudi',
        password: 'secret',
        code: '123456',
        user: { phone: '+62812', email: 'x@y.id', address: 'Jl. Melati 1', verificationCode: '654321' },
        req: { headers: { authorization: 'Bearer t', cookie: 'c' }, body: { refreshToken: 'r' } },
        bank: { accountNo: '123' },
        point: { lat: -6.2, lng: 106.9 },
        message: { body: 'hello' },
        bookingId: 'b-1',
      },
      'x',
    );
    const out = JSON.stringify(lines[0]);
    for (const secret of ['+6281234567890', 'a@b.id', 'Rudi', 'secret', '123456', '+62812', 'x@y.id', 'Jl. Melati', '654321', 'Bearer t', '"r"', '"123"', '-6.2', 'hello']) {
      expect(out).not.toContain(secret);
    }
    expect(lines[0]?.bookingId).toBe('b-1');
  });

  it('keeps error codes (only a top-level `code` is a verification code)', () => {
    const { lines, stream } = capture();
    pino(buildPinoOptions(env, 'api'), stream).error({ err: { type: 'PrismaError', code: 'P2002' } }, 'x');
    expect(lines[0]?.err).toMatchObject({ code: 'P2002' });
  });

  it('logs at info in production and debug in development', () => {
    expect(buildPinoOptions(env, 'api').level).toBe('info');
    expect(buildPinoOptions({ ...env, NODE_ENV: 'development' }, 'api').level).toBe('debug');
  });

  it('pretty-prints only in development', () => {
    expect(buildPinoOptions(env, 'api').transport).toBeUndefined();
    expect(buildPinoOptions({ ...env, NODE_ENV: 'development' }, 'api').transport).toMatchObject({ target: 'pino-pretty' });
  });

  it('covers the fields named in the logging rules', () => {
    for (const field of ['phone', 'email', 'name', 'address', 'password', 'code', 'token', 'accountNo', 'qris', 'ktp', 'body', 'lat', 'lng']) {
      expect(REDACTED_PATHS.some((p) => p.endsWith(field) || p.includes(`${field}`))).toBe(true);
    }
  });
});
