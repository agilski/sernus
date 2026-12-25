import { formatPhone, phoneFromField } from './phone';

describe('phoneFromField', () => {
  it('puts +62 before a number typed after the +62 box', () => {
    expect(phoneFromField('812 9876 5432')).toBe('+6281298765432');
  });

  it('keeps a number typed with its own 0, 62 or +62 start', () => {
    expect(phoneFromField('0812-9876-5432')).toBe('+6281298765432');
    expect(phoneFromField('62 812 9876 5432')).toBe('+6281298765432');
    expect(phoneFromField('+62 812 9876 5432')).toBe('+6281298765432');
  });

  it('gives null for something that is not an Indonesian mobile number', () => {
    expect(phoneFromField('')).toBeNull();
    expect(phoneFromField('21 555 1234')).toBeNull();
    expect(phoneFromField('812')).toBeNull();
  });
});

describe('formatPhone', () => {
  it('writes +62 and the number in groups, as the verify screen shows it', () => {
    expect(formatPhone('+6281298765432')).toBe('+62 812 9876 5432');
    expect(formatPhone('+628129876543')).toBe('+62 812 9876 543');
  });
});
