import { initialsOf } from './initials';

describe('initialsOf', () => {
  it('takes the first letter of the first and last name', () => {
    expect(initialsOf('Tara Anindya')).toBe('TA');
    expect(initialsOf('Tara Putri Anindya')).toBe('TA');
  });

  it('takes one letter for one name, upper-cased', () => {
    expect(initialsOf('ayu')).toBe('A');
  });

  it('ignores extra spaces and gives nothing for an empty name', () => {
    expect(initialsOf('  Budi   Santoso ')).toBe('BS');
    expect(initialsOf('   ')).toBe('');
  });

  it('skips words with no letter or digit, and brackets around a word (Angin Segar AC (Demo) → AD)', () => {
    expect(initialsOf('Angin Segar AC (Demo)')).toBe('AD');
    expect(initialsOf('Bersih & Rapi')).toBe('BR');
    expect(initialsOf('"Ayu"')).toBe('A');
    expect(initialsOf('3M Servis')).toBe('3S');
  });
});
