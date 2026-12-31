import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors } from './index.js';

/**
 * The Figma colour variables, exported by the design chat (figma/sernus-colour-variables.json).
 * Tokens come from Figma variables only (owner decided 2026-12-25): when design sends a new file,
 * replace it and this test lists what changed.
 */
interface FigmaColours {
  variables: { name: string; value: string }[];
  aliases: { name: string; target: string }[];
}
const figma = JSON.parse(readFileSync(join(import.meta.dirname, '../figma/sernus-colour-variables.json'), 'utf8')) as FigmaColours;

const camel = (part: string) => part.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
/** `color/ink` → `neutral.ink`, `brand/primary-light` → `brand.primaryLight`, `tone/info/bg` → `tone.info.bg`. */
const tokenPath = (name: string) => name.split('/').map((part, i) => (i === 0 && part === 'color' ? 'neutral' : camel(part)));
const tokenAt = (name: string): unknown => tokenPath(name).reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], colors);
const hexOf = Object.fromEntries(figma.variables.map((v) => [v.name, v.value.toUpperCase()]));

describe('colour tokens and the Figma variables', () => {
  it.each(figma.variables.map((v) => [v.name, v.value.toUpperCase()]))('%s is a token of %s', (name, value) => {
    expect(tokenAt(name)).toBe(value);
  });

  it.each(figma.aliases.map((a) => [a.name, a.target]))('%s is a token with the value of %s', (name, target) => {
    expect(tokenAt(name)).toBe(hexOf[target]);
  });

  it('has no brand, neutral, grey or hue token that is not a Figma variable', () => {
    const figmaNames = new Set(figma.variables.map((v) => tokenPath(v.name).join('.')));
    const groups = ['brand', 'neutral', 'grey', 'red', 'green', 'amber', 'orange', 'orchid', 'blue', 'social'] as const;
    const extra = groups.flatMap((group) => Object.keys(colors[group]).map((key) => `${group}.${key}`)).filter((path) => !figmaNames.has(path));
    expect(extra).toEqual([]);
  });
});
