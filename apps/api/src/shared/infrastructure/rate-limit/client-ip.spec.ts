import { clientIp } from './client-ip.js';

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
