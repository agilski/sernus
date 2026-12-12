import { containsPattern, escapeLike } from './like.js';

describe('LIKE patterns from user text', () => {
  it('escapes the wildcards and the escape character', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\');
    expect(containsPattern('ac')).toBe('%ac%');
  });
});
