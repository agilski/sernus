import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('provider.dispatch'))('title') };
}

export default async function DispatchPage() {
  const t = await getTranslations('provider.dispatch');
  return <h1 className="text-2xl font-semibold">{t('pending')}</h1>;
}
