// The apps have no Node types, so Jest's own fs and path, typed here.
declare const __dirname: string;
const { existsSync, readFileSync } = jest.requireActual<{ existsSync(path: string): boolean; readFileSync(path: string, encoding: 'utf8'): string }>('fs');
const { join } = jest.requireActual<{ join(...parts: string[]): string }>('path');

// Expo Router only warns at run time when the root layout names a screen that isn't a route, and a
// guard around that name then protects nothing (a folder without its own _layout is not one route:
// "(auth)" must be listed as "(auth)/log-in" and so on).
const appDir = join(__dirname, '..', 'app');
const layout = readFileSync(join(appDir, '_layout.tsx'), 'utf8');
const names = [...layout.matchAll(/<Stack\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]);

const isRoute = (name: string) =>
  existsSync(join(appDir, `${name}.tsx`)) || existsSync(join(appDir, name, '_layout.tsx'));

describe('root layout', () => {
  it('names screens', () => {
    expect(names.length).toBeGreaterThan(0);
  });

  it.each(names)('"%s" is a route', (name) => {
    expect(isRoute(name)).toBe(true);
  });
});
