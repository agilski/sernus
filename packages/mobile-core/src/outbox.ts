import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import type { QueryClient } from '@tanstack/react-query';
import type { PersistQueryClientOptions } from '@tanstack/react-query-persist-client';
import { createEncryptedStorage } from './encrypted-storage.js';
import type { Cipher, KeyValue, SecureKeyValue } from './storage.js';

/**
 * Writes made without signal wait as paused TanStack Query mutations ("Waiting for connection") and
 * go out when the phone is back online, after a restart too: they are saved encrypted on the phone
 * (owner decided 2026-12-24). Only waiting writes are saved, never loaded screens. Each write carries
 * the idempotency key made when the person acted, so a replay is applied once. Register each write
 * with `queryClient.setMutationDefaults(key, { mutationFn })`, so a restarted app knows how to send it.
 */

export const OUTBOX_KEY = 'sernus.outbox';
/** Waiting writes older than this are dropped at start. */
export const OUTBOX_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface OutboxOptions {
  storage: KeyValue;
  secure: SecureKeyValue;
  cipher: Cipher;
  /** How often it saves while things change (default 1 s). */
  throttleTime?: number;
}

export interface Outbox {
  /** For `PersistQueryClientProvider` (add `onSuccess: () => queryClient.resumePausedMutations()`). */
  persistOptions: Omit<PersistQueryClientOptions, 'queryClient'> & { maxAge: number };
}

export function createOutbox({ storage, secure, cipher, throttleTime }: OutboxOptions): Outbox {
  const persister = createAsyncStoragePersister({
    storage: createEncryptedStorage({ storage, secure, cipher, keyName: 'sernus.outbox-key' }),
    key: OUTBOX_KEY,
    ...(throttleTime === undefined ? {} : { throttleTime }),
  });
  return {
    persistOptions: {
      persister,
      maxAge: OUTBOX_MAX_AGE_MS,
      dehydrateOptions: {
        shouldDehydrateQuery: () => false,
        shouldDehydrateMutation: (mutation) => mutation.state.isPaused,
      },
    },
  };
}

/** Writes not sent yet (waiting for signal, or on their way): the sign-out warning's number. */
export const unsentWrites = (queryClient: QueryClient): number =>
  queryClient.getMutationCache().getAll().filter((m) => m.state.isPaused || m.state.status === 'pending').length;

/** Drops every unsent write, in memory and on the phone (sign-out, session ended). */
export async function discardUnsentWrites(queryClient: QueryClient, outbox: Outbox): Promise<void> {
  queryClient.getMutationCache().clear();
  await outbox.persistOptions.persister.removeClient();
}
