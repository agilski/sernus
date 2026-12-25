import { getTranslations } from 'next-intl/server';
import { Link } from '../../../i18n/navigation';

const tabs = [
  { href: '/', key: 'home' },
  { href: '/providers', key: 'providers' },
  { href: '/bookings', key: 'bookings' },
  { href: '/profile', key: 'profile' },
] as const;

/** Customer web: public pages are server-rendered for SEO; logged-in actions call the API from the browser. */
export default async function CustomerLayout({ children }: LayoutProps<'/[locale]'>) {
  const [t, common] = await Promise.all([getTranslations('customer.tabs'), getTranslations('common')]);
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b border-neutral-line bg-neutral-white">
        <nav className="mx-auto flex max-w-5xl items-center gap-6 px-4 py-3">
          <span className="text-lg font-bold text-brand-primary">{common('appName')}</span>
          {tabs.map((tab) => (
            <Link key={tab.href} href={tab.href} className="text-sm text-neutral-muted hover:text-brand-primary">
              {t(tab.key)}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
