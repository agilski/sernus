import { Figtree } from 'next/font/google';
import type { ReactNode } from 'react';
import '../app/globals.css';

const figtree = Figtree({
  variable: '--font-figtree',
  subsets: ['latin'],
});

/** The <html> and <body> every root layout (customer, provider, admin) renders. */
export function HtmlShell({ lang, children }: { lang: string; children: ReactNode }) {
  return (
    <html lang={lang} className={`${figtree.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
