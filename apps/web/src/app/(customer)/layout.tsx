import Link from 'next/link';

const tabs = [
  { href: '/', label: 'Home' },
  { href: '/providers', label: 'Providers' },
  { href: '/bookings', label: 'Bookings' },
  { href: '/profile', label: 'Profile' },
] as const;

/** Customer web: public pages are server-rendered for SEO; logged-in actions call the API from the browser. */
export default function CustomerLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b border-neutral-100 bg-neutral-0">
        <nav className="mx-auto flex max-w-5xl items-center gap-6 px-4 py-3">
          <span className="text-lg font-bold text-brand-primary">Sernus</span>
          {tabs.map((tab) => (
            <Link key={tab.href} href={tab.href} className="text-sm text-neutral-700 hover:text-brand-primary">
              {tab.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
