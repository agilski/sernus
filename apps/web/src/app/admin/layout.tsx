import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { HtmlShell } from '../../components/html-shell';
import { messagesFor } from '../../i18n/messages';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common');
  return { title: { default: t('adminAppName'), template: `%s · ${t('adminAppName')}` } };
}

/** Root layout of the Sernus admin: onboard providers, manage categories, support, audit trail. */
export default async function AdminLayout({ children }: LayoutProps<'/admin'>) {
  const [lang, t] = await Promise.all([getLocale(), getTranslations('common')]);
  return (
    <HtmlShell lang={lang}>
      <NextIntlClientProvider messages={messagesFor(lang, 'admin')}>
        <div className="flex min-h-full flex-1">
          <aside className="w-56 border-r border-neutral-line bg-neutral-white p-4 font-semibold text-neutral-ink">{t('adminAppName')}</aside>
          <main className="flex-1 p-8">{children}</main>
        </div>
      </NextIntlClientProvider>
    </HtmlShell>
  );
}
