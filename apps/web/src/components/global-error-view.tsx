'use client';

import { defaultLocale, isLocale, messages, type Locale } from '@sernus/i18n';
import * as Sentry from '@sentry/nextjs';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/** The locale the path starts with (`/en/...`); provider and admin paths have none, so the default. */
export function usePathLocale(): Locale {
  const segment = usePathname()?.split('/')[1];
  return isLocale(segment) ? segment : defaultLocale;
}

/**
 * What `app/global-error.tsx` shows when even the root layout failed: no layout and no intl provider
 * are left, so the copy is read straight from `@sernus/i18n` in the locale of the path (`/en/...`).
 * Reports the error to Sentry, which the root error boundary otherwise swallows.
 */
export function GlobalErrorView({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const copy = messages[usePathLocale()].common.error;

  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-neutral-bg p-6 text-center">
      <h1 className="text-2xl font-bold text-neutral-ink">{copy.title}</h1>
      <p className="text-neutral-muted">{copy.body}</p>
      <button type="button" onClick={reset} className="mt-2 rounded-md bg-brand-primary px-5 py-2 font-semibold text-neutral-white">
        {copy.retry}
      </button>
    </main>
  );
}
