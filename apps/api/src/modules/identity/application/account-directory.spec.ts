import { describe, expect, it } from 'vitest';
import { InMemoryUserAccounts } from '../../../../test/fakes/identity.fakes.js';
import { aUser } from '../../../../test/builders/user.builder.js';
import { AccountDirectory } from './account-directory.js';

describe('AccountDirectory', () => {
  it('gives names, and each account’s saved language (English when unknown)', async () => {
    const users = new InMemoryUserAccounts();
    const tara = aUser().withId('0190a000-0000-7000-8000-0000000000d1').withLocale('id').build();
    await users.save(tara);
    const directory = new AccountDirectory(users);
    const unknown = '0190a000-0000-7000-8000-0000000000d9';
    expect(await directory.namesOf([tara.id, unknown])).toEqual(new Map([[tara.id, tara.props().name], [unknown, null]]));
    expect(await directory.localesOf([tara.id, unknown])).toEqual(new Map([[tara.id, 'id'], [unknown, 'en']]));
  });
});
