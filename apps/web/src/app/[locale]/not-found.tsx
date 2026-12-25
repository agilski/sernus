import { getTranslations } from 'next-intl/server';
import { Link } from '../../i18n/navigation';

export default async function NotFound() {
  const t = await getTranslations('common.notFound');
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-16">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <p className="mt-2 text-neutral-muted">{t('body')}</p>
      <Link href="/" className="mt-6 inline-block text-brand-primary">
        {t('home')}
      </Link>
    </main>
  );
}
