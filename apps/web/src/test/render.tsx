import { defaultLocale, type Locale } from '@sernus/i18n';
import { render, type RenderOptions } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { messagesFor } from '../i18n/messages';

interface IntlRenderOptions extends Omit<RenderOptions, 'wrapper'> {
  app?: 'customer' | 'provider' | 'admin';
  locale?: Locale;
}

/** Renders a client component with the copy its app's browser gets (as the layouts provide it). */
export function renderWithIntl(ui: ReactElement, { app = 'customer', locale = defaultLocale, ...options }: IntlRenderOptions = {}) {
  return render(ui, {
    wrapper: ({ children }) => (
      <NextIntlClientProvider locale={locale} messages={messagesFor(locale, app)}>
        {children}
      </NextIntlClientProvider>
    ),
    ...options,
  });
}
