import { clientIp, rateLimitKey } from './client-ip.js';

describe('clientIp (the key for per-IP rate limits)', () => {
  const req = (headers: Record<string, string | string[]>, ip = '10.0.0.7') => ({ headers, ip });

  it('uses the header the hosting edge sets, when one is configured (Railway: x-real-ip)', () => {
    expect(clientIp(req({ 'x-real-ip': '198.51.100.4' }), 'x-real-ip')).toBe('198.51.100.4');
  });

  it('reads the header case-insensitively and trims it', () => {
    expect(clientIp(req({ 'x-real-ip': ' 198.51.100.4 ' }), 'X-Real-IP')).toBe('198.51.100.4');
  });

  it('falls back to the connection address when the header is missing', () => {
    expect(clientIp(req({}), 'x-real-ip')).toBe('10.0.0.7');
  });

  it('uses the connection address when no header is configured (local, CI)', () => {
    expect(clientIp(req({ 'x-real-ip': '198.51.100.4' }), undefined)).toBe('10.0.0.7');
  });
});

describe('rateLimitKey (who a rate limit counts)', () => {
  const req = (user?: { userId: string }) => ({ headers: { 'x-real-ip': '198.51.100.4' }, ip: '10.0.0.7', user });

  it('counts a logged-in request by its user', () => {
    expect(rateLimitKey(req({ userId: 'u-1' }), 'x-real-ip')).toBe('user:u-1');
  });

  it('gives two users behind one address their own counts', () => {
    expect(rateLimitKey(req({ userId: 'u-1' }), 'x-real-ip')).not.toBe(rateLimitKey(req({ userId: 'u-2' }), 'x-real-ip'));
  });

  it('counts a request without a user by its client IP', () => {
    expect(rateLimitKey(req(), 'x-real-ip')).toBe('ip:198.51.100.4');
    expect(rateLimitKey(req(), undefined)).toBe('ip:10.0.0.7');
  });
});
