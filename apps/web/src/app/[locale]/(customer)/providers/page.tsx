import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('customer.tabs'))('providers') };
}

export default async function ProvidersPage() {
  const t = await getTranslations('customer.tabs');
  return <h1 className="text-2xl font-semibold">{t('providers')}</h1>;
}
