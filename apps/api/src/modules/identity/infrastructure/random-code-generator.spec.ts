import { createCodeGenerator } from './random-code-generator.js';

describe('createCodeGenerator', () => {
  it('makes random 6-digit codes, leading zeros included', () => {
    const generator = createCodeGenerator(undefined);
    const codes = Array.from({ length: 200 }, () => generator.generate());
    expect(codes.every((code) => /^\d{6}$/.test(code))).toBe(true);
    expect(new Set(codes).size).toBeGreaterThan(190);
  });

  it('always gives the dev code when one is configured (never in production: config refuses it)', () => {
    const generator = createCodeGenerator('246810');
    expect([generator.generate(), generator.generate()]).toEqual(['246810', '246810']);
  });
});
