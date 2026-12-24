'use client';

import { GlobalErrorView, usePathLocale } from '../components/global-error-view';
import { HtmlShell } from '../components/html-shell';

/** Last-resort error page, shown when a root layout itself fails: it replaces the layout, so it brings its own <html>. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <HtmlShell lang={usePathLocale()}>
      <GlobalErrorView error={error} reset={reset} />
    </HtmlShell>
  );
}
