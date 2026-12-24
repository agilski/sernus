import { messages } from '@sernus/i18n';
import { describe, expect, it } from 'vitest';
import { messagesFor } from './messages';

describe('messagesFor', () => {
  it('gives an app the shared copy and its own, not the other apps’ copy', () => {
    expect(messagesFor('en', 'customer')).toEqual({ common: messages.en.common, customer: messages.en.customer });
    expect(Object.keys(messagesFor('en', 'provider')).sort()).toEqual(['common', 'provider']);
    expect(Object.keys(messagesFor('en', 'admin')).sort()).toEqual(['admin', 'common']);
  });
});
