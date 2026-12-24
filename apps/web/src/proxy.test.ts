import { describe, expect, it } from 'vitest';
import { config } from './proxy';

// The matcher is one path pattern; as a regular expression it says which paths get a locale.
const runsOn = (path: string) => config.matcher.some((pattern) => new RegExp(`^${pattern}$`).test(path));

describe('proxy matcher', () => {
  it('runs on customer paths, so they get the visitor’s locale', () => {
    for (const path of ['/', '/providers', '/providers/abc', '/bookings', '/en', '/en/profile', '/administrator']) expect(runsOn(path), path).toBe(true);
  });

  it('leaves the provider and admin apps, the API proxy, Next internals and files alone', () => {
    for (const path of ['/provider', '/provider/jobs', '/admin', '/admin/areas', '/api', '/api/x', '/_next/static/a.js', '/favicon.ico', '/robots.txt']) expect(runsOn(path), path).toBe(false);
  });
});
