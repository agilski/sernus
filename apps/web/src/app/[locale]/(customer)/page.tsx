import { getTranslations } from 'next-intl/server';

export default async function HomePage() {
  const [common, home] = await Promise.all([getTranslations('common'), getTranslations('customer.home')]);
  return (
    <section>
      <h1 className="text-3xl font-bold">{common('appName')}</h1>
      <p className="mt-2 text-neutral-muted">{home('tagline')}</p>
    </section>
  );
}
