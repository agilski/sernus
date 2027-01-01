import { chipsFor, hasSentence, toggleSentence } from './review-chips';

describe('chipsFor: chips follow the stars', () => {
  it('none before a rating', () => {
    expect(chipsFor(0, 'ac')).toEqual({ kind: null, chips: [] });
  });
  it('4–5 stars: what went well, with the AC chip only for AC', () => {
    expect(chipsFor(4, 'ac')).toEqual({ kind: 'good', chips: ['onTime', 'tidy', 'friendly', 'explained', 'fairPrice', 'acCold'] });
    expect(chipsFor(5, 'massage')).toEqual({ kind: 'good', chips: ['onTime', 'tidy', 'friendly', 'explained', 'fairPrice'] });
    expect(chipsFor(5, null).chips).not.toContain('acCold');
  });
  it('1–3 stars: what could be better', () => {
    expect(chipsFor(3, 'ac')).toEqual({ kind: 'bad', chips: ['late', 'messy', 'noExplain', 'priceUp', 'notFixed'] });
    expect(chipsFor(1, 'ac').kind).toBe('bad');
  });
});

describe('a chip is ticked only while its exact sentence is in the comment', () => {
  it('finds the exact sentence only', () => {
    expect(hasSentence('Arrived on time. Tidy work, left the room clean.', 'Arrived on time.')).toBe(true);
    expect(hasSentence('Arrived on time, mostly.', 'Arrived on time.')).toBe(false);
    expect(hasSentence('', 'Arrived on time.')).toBe(false);
  });
});

describe('toggleSentence', () => {
  it('adds the sentence after the text, with one space', () => {
    expect(toggleSentence('', 'Arrived on time.')).toBe('Arrived on time.');
    expect(toggleSentence('Arrived on time.', 'Tidy work, left the room clean.')).toBe('Arrived on time. Tidy work, left the room clean.');
    expect(toggleSentence('Great job ', 'Fair price.')).toBe('Great job Fair price.');
  });
  it('takes a ticked chip’s sentence out and never the customer’s own words', () => {
    expect(toggleSentence('Arrived on time. Tidy work, left the room clean.', 'Arrived on time.')).toBe('Tidy work, left the room clean.');
    expect(toggleSentence('Great. Arrived on time. Thanks!', 'Arrived on time.')).toBe('Great. Thanks!');
    expect(toggleSentence('Arrived on time.', 'Arrived on time.')).toBe('');
  });
});
