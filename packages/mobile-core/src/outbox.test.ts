import { MutationObserver, onlineManager, QueryClient } from '@tanstack/react-query';
import { persistQueryClientRestore, persistQueryClientSave } from '@tanstack/react-query-persist-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEncryptedStorage } from './encrypted-storage.js';
import { createOutbox, discardUnsentWrites, unsentWrites, type Outbox } from './outbox.js';
import { memoryKeyValue, webCipher } from './testing/fakes.js';

type Note = { idempotencyKey: string; address: string };

const storage = memoryKeyValue();
const secure = memoryKeyValue();
const newOutbox = () => createOutbox({ storage, secure, cipher: webCipher, throttleTime: 0 });

function clientWith(send: (note: Note) => Promise<string>) {
  const client = new QueryClient();
  client.setMutationDefaults(['note'], { mutationFn: send });
  return client;
}

const writeOffline = (client: QueryClient, note: Note) => {
  void new MutationObserver<string, Error, Note>(client, { mutationKey: ['note'] }).mutate(note).catch(() => {});
};

const save = (client: QueryClient, outbox: Outbox) =>
  persistQueryClientSave({ queryClient: client, persister: outbox.persistOptions.persister, dehydrateOptions: outbox.persistOptions.dehydrateOptions });

const savedText = async () => (await createEncryptedStorage({ storage, secure, cipher: webCipher, keyName: 'sernus.outbox-key' }).getItem('sernus.outbox')) ?? '';

afterEach(() => {
  onlineManager.setOnline(true);
  storage.disk.clear();
  secure.disk.clear();
});

describe('outbox', () => {
  it('keeps a write made offline, encrypted, and sends it with the same idempotency key after a restart', async () => {
    onlineManager.setOnline(false);
    const before = vi.fn(async (_note: Note) => 'ok');
    const first = clientWith(before);
    writeOffline(first, { idempotencyKey: 'k1', address: 'Jl. Melati 5' });
    await vi.waitFor(() => expect(unsentWrites(first)).toBe(1));
    await save(first, newOutbox());

    expect([...storage.disk.values()].join()).not.toContain('Melati');

    const after = vi.fn(async (_note: Note) => 'ok');
    const second = clientWith(after);
    await persistQueryClientRestore({ queryClient: second, persister: newOutbox().persistOptions.persister, maxAge: newOutbox().persistOptions.maxAge });
    onlineManager.setOnline(true);
    await second.resumePausedMutations();

    expect(after).toHaveBeenCalledTimes(1);
    expect(after.mock.calls[0]?.[0]).toEqual({ idempotencyKey: 'k1', address: 'Jl. Melati 5' });
    expect(before).not.toHaveBeenCalled();
  });

  it('saves waiting writes only, not loaded screens (no personal data on the phone beyond the writes)', async () => {
    onlineManager.setOnline(false);
    const client = clientWith(async () => 'ok');
    client.setQueryData(['me'], { phone: '+62811' });
    writeOffline(client, { idempotencyKey: 'k1', address: 'x' });
    await vi.waitFor(() => expect(unsentWrites(client)).toBe(1));

    await save(client, newOutbox());

    expect(await savedText()).not.toContain('+62811');
    expect(await savedText()).toContain('k1');
  });

  it('counts writes not sent yet, and discards them from memory and the phone', async () => {
    onlineManager.setOnline(false);
    const client = clientWith(async () => 'ok');
    const outbox = newOutbox();
    writeOffline(client, { idempotencyKey: 'k1', address: 'x' });
    writeOffline(client, { idempotencyKey: 'k2', address: 'y' });
    await vi.waitFor(() => expect(unsentWrites(client)).toBe(2));
    await save(client, outbox);

    await discardUnsentWrites(client, outbox);

    expect(unsentWrites(client)).toBe(0);
    expect(storage.disk.has('sernus.outbox')).toBe(false);
  });
});
