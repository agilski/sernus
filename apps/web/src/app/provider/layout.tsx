import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { HtmlShell } from '../../components/html-shell';
import { messagesFor } from '../../i18n/messages';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common');
  return { title: { default: t('providerAppName'), template: `%s · ${t('providerAppName')}` }, description: t('description') };
}

/** Root layout of the provider web (owners and admins). No locale in the URL: it follows the member's language. */
export default async function ProviderLayout({ children }: LayoutProps<'/provider'>) {
  const [lang, t] = await Promise.all([getLocale(), getTranslations('common')]);
  return (
    <HtmlShell lang={lang}>
      <NextIntlClientProvider messages={messagesFor(lang, 'provider')}>
        <div className="flex min-h-full flex-1">
          <aside className="w-56 border-r border-neutral-line bg-neutral-white p-4 font-semibold text-brand-primary">{t('providerAppName')}</aside>
          <main className="flex-1 p-8">{children}</main>
        </div>
      </NextIntlClientProvider>
    </HtmlShell>
  );
}
