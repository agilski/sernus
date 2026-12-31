import { MutationObserver, onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { persistQueryClientSave } from '@tanstack/react-query-persist-client';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './auth-provider.js';
import { createOutbox } from './outbox.js';
import { memoryKeyValue, webCipher } from './testing/fakes.js';
import { createTokenStore } from './token-store.js';

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

function Probe() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="status">{auth.status}</span>
      <span data-testid="unsent">{auth.unsentWrites}</span>
      <span data-testid="logIns">{auth.logIns}</span>
      <button onClick={() => void auth.signIn({ accessToken: 'a2', refreshToken: 'r2' })}>sign in</button>
      <button onClick={() => void auth.signOut()}>sign out</button>
    </div>
  );
}

async function setup({ signedIn = false, logOut = vi.fn(async () => {}), onForget = vi.fn(async () => {}) } = {}) {
  const secure = memoryKeyValue();
  const tokens = createTokenStore(secure);
  if (signedIn) await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
  const queryClient = new QueryClient();
  queryClient.setMutationDefaults(['note'], { mutationFn: async () => 'ok' });
  const outboxStorage = memoryKeyValue();
  const outboxSecure = memoryKeyValue();
  const outbox = createOutbox({ storage: outboxStorage, secure: outboxSecure, cipher: webCipher, session: tokens, throttleTime: 0 });
  let endSession = () => {};
  const subscribeSessionEnded = (listener: () => void) => {
    endSession = listener;
    return () => {};
  };
  render(
    <AuthProvider tokens={tokens} queryClient={queryClient} outbox={outbox} logOut={logOut} subscribeSessionEnded={subscribeSessionEnded} onForget={onForget}>
      <Probe />
    </AuthProvider>,
  );
  return { tokens, secure, queryClient, outbox, outboxStorage, outboxSecure, logOut, onForget, endSession: () => act(() => endSession()) };
}

const status = () => screen.getByTestId('status').textContent;
const writeOffline = (client: QueryClient) => {
  onlineManager.setOnline(false);
  void new MutationObserver<string, Error, { idempotencyKey: string }>(client, { mutationKey: ['note'] }).mutate({ idempotencyKey: 'k1' }).catch(() => {});
};

describe('AuthProvider', () => {
  it('counts log ins, so a new session over the old one still shows as new (push registers again)', async () => {
    await setup({ signedIn: true });
    await waitFor(() => expect(status()).toBe('signedIn'));
    expect(screen.getByTestId('logIns').textContent).toBe('0');
    act(() => screen.getByText('sign in').click());
    await waitFor(() => expect(screen.getByTestId('logIns').textContent).toBe('1'));
    expect(status()).toBe('signedIn');
  });

  it('starts signed out without saved tokens, and signed in with them', async () => {
    await setup();
    await waitFor(() => expect(status()).toBe('signedOut'));
    cleanup();

    await setup({ signedIn: true });
    await waitFor(() => expect(status()).toBe('signedIn'));
  });

  it('signs in by saving the tokens', async () => {
    const { tokens } = await setup();
    await waitFor(() => expect(status()).toBe('signedOut'));

    act(() => screen.getByText('sign in').click());

    await waitFor(() => expect(status()).toBe('signedIn'));
    expect(await tokens.read()).toEqual({ accessToken: 'a2', refreshToken: 'r2' });
  });

  it('signing in over another session logs that one out and drops its cached data first', async () => {
    const { tokens, queryClient, logOut } = await setup({ signedIn: true });
    await waitFor(() => expect(status()).toBe('signedIn'));
    queryClient.setQueryData(['session'], { userId: 'previous-account' });

    act(() => screen.getByText('sign in').click());

    await waitFor(async () => expect(await tokens.read()).toEqual({ accessToken: 'a2', refreshToken: 'r2' }));
    expect(logOut).toHaveBeenCalledWith('r1');
    expect(queryClient.getQueryData(['session'])).toBeUndefined();
    expect(status()).toBe('signedIn');
  });

  it('a screen still showing data during the switch reloads it as the new account, never the old one', async () => {
    const { tokens, queryClient } = await setup({ signedIn: true });
    await waitFor(() => expect(status()).toBe('signedIn'));
    const who = new QueryObserver(queryClient, { queryKey: ['who'], queryFn: async () => (await tokens.read())?.accessToken ?? null });
    const unsubscribe = who.subscribe(() => {});
    await waitFor(() => expect(queryClient.getQueryData(['who'])).toBe('a1'));

    act(() => screen.getByText('sign in').click());

    await waitFor(() => expect(queryClient.getQueryData(['who'])).toBe('a2'));
    unsubscribe();
  });

  it('signing in when nobody was signed in logs nothing out', async () => {
    const { logOut } = await setup();
    await waitFor(() => expect(status()).toBe('signedOut'));

    act(() => screen.getByText('sign in').click());

    await waitFor(() => expect(status()).toBe('signedIn'));
    expect(logOut).not.toHaveBeenCalled();
  });

  it('counts writes not sent yet, for the sign-out warning', async () => {
    const { queryClient } = await setup({ signedIn: true });

    act(() => writeOffline(queryClient));

    await waitFor(() => expect(screen.getByTestId('unsent').textContent).toBe('1'));
  });

  it('signs out: ends the session on the server, then forgets tokens, loaded data and unsent writes', async () => {
    const { tokens, queryClient, logOut } = await setup({ signedIn: true });
    await waitFor(() => expect(status()).toBe('signedIn'));
    queryClient.setQueryData(['me'], { name: 'Ayu' });
    act(() => writeOffline(queryClient));
    await waitFor(() => expect(screen.getByTestId('unsent').textContent).toBe('1'));

    act(() => screen.getByText('sign out').click());

    await waitFor(() => expect(status()).toBe('signedOut'));
    expect(logOut).toHaveBeenCalledWith('r1');
    expect(await tokens.read()).toBeNull();
    expect(queryClient.getQueryData(['me'])).toBeUndefined();
    expect(screen.getByTestId('unsent').textContent).toBe('0');
  });

  it('drops unsent writes before forgetting the tokens, so none is left behind for the next account', async () => {
    const { tokens, queryClient, outbox, outboxStorage } = await setup({ signedIn: true });
    await waitFor(() => expect(status()).toBe('signedIn'));
    act(() => writeOffline(queryClient));
    await persistQueryClientSave({ queryClient, persister: outbox.persistOptions.persister, dehydrateOptions: outbox.persistOptions.dehydrateOptions });
    const steps: string[] = [];
    vi.spyOn(outboxStorage, 'removeItem').mockImplementation(async (name) => {
      steps.push('outbox');
      outboxStorage.disk.delete(name);
    });
    const clear = tokens.clear.bind(tokens);
    vi.spyOn(tokens, 'clear').mockImplementation(async () => {
      steps.push('tokens');
      await clear();
    });

    act(() => screen.getByText('sign out').click());

    await waitFor(() => expect(status()).toBe('signedOut'));
    expect(steps).toEqual(['outbox', 'tokens']);
  });

  it('drops writes left on the phone from before when someone signs in', async () => {
    const { tokens, outboxStorage, outboxSecure } = await setup();
    await waitFor(() => expect(status()).toBe('signedOut'));
    outboxStorage.disk.set('sernus.outbox', 'sealed writes of the last account');
    outboxSecure.disk.set('sernus.outbox-key', 'its key');

    act(() => screen.getByText('sign in').click());

    await waitFor(() => expect(status()).toBe('signedIn'));
    expect(outboxStorage.disk.has('sernus.outbox')).toBe(false);
    expect(outboxSecure.disk.has('sernus.outbox-key')).toBe(false);
    expect(await tokens.read()).toEqual({ accessToken: 'a2', refreshToken: 'r2' });
  });

  it('still signs out on the phone when the server cannot be reached', async () => {
    const { tokens } = await setup({ signedIn: true, logOut: vi.fn(async () => Promise.reject(new TypeError('offline'))) });
    await waitFor(() => expect(status()).toBe('signedIn'));

    act(() => screen.getByText('sign out').click());

    await waitFor(() => expect(status()).toBe('signedOut'));
    expect(await tokens.read()).toBeNull();
  });

  it('shows sign-in when the server ended the session, dropping loaded data and unsent writes', async () => {
    const { queryClient, endSession, logOut } = await setup({ signedIn: true });
    await waitFor(() => expect(status()).toBe('signedIn'));
    queryClient.setQueryData(['me'], { name: 'Ayu' });
    act(() => writeOffline(queryClient));

    endSession();

    await waitFor(() => expect(status()).toBe('signedOut'));
    expect(queryClient.getQueryData(['me'])).toBeUndefined();
    expect(screen.getByTestId('unsent').textContent).toBe('0');
    expect(logOut).not.toHaveBeenCalled();
  });

  describe('onForget: what the app keeps on the phone for an account (recent searches, remembered filters)', () => {
    it('runs when signing out', async () => {
      const { onForget } = await setup({ signedIn: true });
      await waitFor(() => expect(status()).toBe('signedIn'));
      act(() => screen.getByText('sign out').click());
      await waitFor(() => expect(status()).toBe('signedOut'));
      expect(onForget).toHaveBeenCalledTimes(1);
    });

    it('runs when the server ended the session', async () => {
      const { onForget, endSession } = await setup({ signedIn: true });
      await waitFor(() => expect(status()).toBe('signedIn'));
      endSession();
      await waitFor(() => expect(status()).toBe('signedOut'));
      expect(onForget).toHaveBeenCalledTimes(1);
    });

    it('runs when signing in over another session, but not when nobody was signed in', async () => {
      const first = await setup({ signedIn: true });
      await waitFor(() => expect(status()).toBe('signedIn'));
      act(() => screen.getByText('sign in').click());
      await waitFor(async () => expect(await first.tokens.read()).toEqual({ accessToken: 'a2', refreshToken: 'r2' }));
      expect(first.onForget).toHaveBeenCalledTimes(1);
      cleanup();

      const guest = await setup();
      await waitFor(() => expect(status()).toBe('signedOut'));
      act(() => screen.getByText('sign in').click());
      await waitFor(() => expect(status()).toBe('signedIn'));
      expect(guest.onForget).not.toHaveBeenCalled();
    });

    it('a failing onForget still signs out', async () => {
      const { tokens } = await setup({ signedIn: true, onForget: vi.fn(async () => Promise.reject(new Error('disk'))) });
      await waitFor(() => expect(status()).toBe('signedIn'));
      act(() => screen.getByText('sign out').click());
      await waitFor(() => expect(status()).toBe('signedOut'));
      expect(await tokens.read()).toBeNull();
    });
  });
});
