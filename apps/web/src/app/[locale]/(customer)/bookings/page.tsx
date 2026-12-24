import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('customer.tabs'))('bookings') };
}

export default async function BookingsPage() {
  const t = await getTranslations('customer.tabs');
  return <h1 className="text-2xl font-semibold">{t('bookings')}</h1>;
}
