import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { colors } from '@sernus/ui-tokens';
import { describe, expect, it } from 'vitest';

/** The Tailwind theme in globals.css repeats the ui-tokens colours: each token is a `--color-…` with the same hex. */
const css = readFileSync(join(import.meta.dirname, 'globals.css'), 'utf8');
const themeColours = Object.fromEntries([...css.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map(([, name, hex]) => [name, hex!.toUpperCase()]));

const kebab = (key: string) => key.replace(/_/g, '-').replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
/** `{ tone: { info: { bg } } }` → `tone-info-bg`; booking status pairs are `status-<status>` (fg) and `status-<status>-bg`. */
function flatten(node: object, prefix: string[] = []): [string, string][] {
  return Object.entries(node).flatMap(([key, value]): [string, string][] => {
    const path = key === 'fg' ? prefix : [...prefix, kebab(key)];
    return typeof value === 'string' ? [[path.join('-'), value]] : flatten(value as object, path);
  });
}
const { bookingStatus, ...rest } = colors;
const tokens = [...flatten(rest), ...flatten(bookingStatus, ['status'])];

describe('web theme colours', () => {
  it.each(tokens)('--color-%s is the token %s', (name, hex) => {
    expect(themeColours[name]).toBe(hex);
  });

  it('has no colour that is not a token', () => {
    const names = new Set(tokens.map(([name]) => name));
    expect(Object.keys(themeColours).filter((name) => !names.has(name))).toEqual([]);
  });
});
