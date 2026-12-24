import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { locale } from 'next/root-params';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { messagesFor } from '../../i18n/messages';
import { HtmlShell } from '../../components/html-shell';
import { routing } from '../../i18n/routing';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common');
  return {
    title: { default: t('appName'), template: `%s · ${t('appName')}` },
    description: t('description'),
  };
}

/** One static copy per locale (`/en`, later `/id`); Cache Components needs every root param listed. */
export function generateStaticParams() {
  return routing.locales.map((l) => ({ locale: l }));
}

/** Root layout of the customer web, under `/[locale]`. */
export default async function LocaleLayout({ children }: LayoutProps<'/[locale]'>) {
  // `[locale]` catches every first path segment: anything but a shipped locale is a 404.
  const active = await locale();
  if (!hasLocale(routing.locales, active)) notFound();
  return (
    <HtmlShell lang={active}>
      <NextIntlClientProvider messages={messagesFor(active, 'customer')}>{children}</NextIntlClientProvider>
    </HtmlShell>
  );
}
