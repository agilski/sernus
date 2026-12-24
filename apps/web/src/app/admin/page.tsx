import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('admin.home'))('metaTitle') };
}

export default async function AdminPage() {
  const t = await getTranslations('admin.home');
  return <h1 className="text-2xl font-semibold">{t('title')}</h1>;
}
