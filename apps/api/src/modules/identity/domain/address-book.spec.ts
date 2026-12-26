import { RuleViolationError } from '../../../shared/domain/errors.js';
import { AddressBook, MAX_SAVED_ADDRESSES, type SavedAddressProps } from './address-book.js';

const USER = '0193b6f2-7c1e-7000-8000-00000000a001';
const T = (minute: number) => new Date(Date.UTC(2026, 11, 10, 3, minute));
const home = { label: 'Home', address: 'Jl. Melati 5, Bekasi', lat: -6.2383, lng: 106.9756 };

const ruleCode = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof RuleViolationError) return error.code;
    throw error;
  }
  return undefined;
};

const bookWith = (count: number) => {
  const book = AddressBook.restore(USER, []);
  for (let i = 0; i < count; i++) book.add({ id: `a${i}`, ...home, label: `Place ${i}`, now: T(i) });
  return book;
};
const defaults = (book: AddressBook) => book.addresses().filter((a) => a.isDefault).map((a) => a.id);

describe('AddressBook (CA-16)', () => {
  it('makes the first address the default', () => {
    const book = bookWith(1);
    expect(defaults(book)).toEqual(['a0']);
  });

  it('adds later addresses as non-default unless asked', () => {
    const book = bookWith(2);
    expect(defaults(book)).toEqual(['a0']);
    book.add({ id: 'a2', ...home, makeDefault: true, now: T(5) });
    expect(defaults(book)).toEqual(['a2']);
  });

  it(`keeps at most ${MAX_SAVED_ADDRESSES} addresses`, () => {
    const book = bookWith(MAX_SAVED_ADDRESSES);
    expect(ruleCode(() => book.add({ id: 'extra', ...home, now: T(30) }))).toBe('ADDRESS_LIMIT');
  });

  it('edits an address and can make it the default', () => {
    const book = bookWith(2);
    book.update('a1', { label: 'Office', makeDefault: true }, T(10));
    expect(book.addresses().find((a) => a.id === 'a1')).toMatchObject({ label: 'Office', isDefault: true, updatedAt: T(10) });
    expect(defaults(book)).toEqual(['a1']);
  });

  it('keeps an optional note for the provider, blank meaning none', () => {
    const book = AddressBook.restore(USER, []);
    book.add({ id: 'a0', ...home, note: '  Blue gate, next to the bakery ', now: T(0) });
    book.add({ id: 'a1', ...home, note: '   ', now: T(1) });
    book.add({ id: 'a2', ...home, now: T(2) });
    expect(book.find('a0').note).toBe('Blue gate, next to the bakery');
    expect(book.find('a1').note).toBeNull();
    expect(book.find('a2').note).toBeNull();
  });

  it('changes or clears the note, and leaves it alone when not sent', () => {
    const book = AddressBook.restore(USER, []);
    book.add({ id: 'a0', ...home, note: 'Blue gate', now: T(0) });
    book.update('a0', { label: 'Mom' }, T(1));
    expect(book.find('a0').note).toBe('Blue gate');
    book.update('a0', { note: 'Green gate' }, T(2));
    expect(book.find('a0').note).toBe('Green gate');
    book.update('a0', { note: null }, T(3));
    expect(book.find('a0').note).toBeNull();
    book.update('a0', { note: 'x' }, T(4));
    book.update('a0', { note: '' }, T(5));
    expect(book.find('a0').note).toBeNull();
  });

  it('refuses to unset the default by editing (pick another default instead)', () => {
    const book = bookWith(2);
    expect(ruleCode(() => book.update('a0', { makeDefault: false }, T(10)))).toBe('DEFAULT_ADDRESS_REQUIRED');
  });

  it('removing the default makes the newest other address the default', () => {
    const book = bookWith(3);
    book.remove('a0');
    expect(book.addresses().map((a) => a.id).sort()).toEqual(['a1', 'a2']);
    expect(defaults(book)).toEqual(['a2']);
  });

  it('can remove the last address', () => {
    const book = bookWith(1);
    book.remove('a0');
    expect(book.addresses()).toEqual([]);
  });

  it('an unknown address id is not found', () => {
    expect(() => bookWith(1).update('nope', { label: 'x' }, T(1))).toThrow('Address not found');
    expect(() => bookWith(1).remove('nope')).toThrow('Address not found');
  });

  it('lists the default first, then newest first', () => {
    const book = bookWith(3);
    expect(book.addresses().map((a) => a.id)).toEqual(['a0', 'a2', 'a1']);
  });

  it('reports what changed since it was read, so only that is written', () => {
    const stored: SavedAddressProps[] = bookWith(2).addresses();
    const book = AddressBook.restore(USER, stored);
    book.add({ id: 'a2', ...home, makeDefault: true, now: T(9) });
    book.remove('a1');
    const changes = book.changes();
    expect(changes.created.map((a) => a.id)).toEqual(['a2']);
    expect(changes.updated.map((a) => a.id)).toEqual(['a0']);
    expect(changes.deleted).toEqual(['a1']);
  });
});
