import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { Locale } from '@/i18n/routing';

const links = ['report', 'indicator', 'submission', 'site'] as const;

export default async function HomePage({ params }: PageProps<'/[locale]'>) {
  setRequestLocale((await params).locale as Locale);
  const t = await getTranslations('home');

  return (
    <>
      <section className="max-w-3xl py-14 sm:py-20">
        <h1 className="text-3xl leading-snug font-semibold text-balance sm:text-5xl sm:leading-tight">{t('title')}</h1>
        <p className="mt-6 text-lg leading-relaxed text-muted">{t('intro')}</p>
        <p className="mt-6 border-s-4 border-reed ps-4 leading-relaxed">{t('status')}</p>
      </section>

      <section aria-labelledby="chain">
        <h2 id="chain" className="text-xl font-semibold">
          {t('chain.title')}
        </h2>
        <ol className="mt-6 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {links.map((link) => (
            <li key={link} className="bg-surface p-5">
              <h3 className="font-semibold text-river">{t(`chain.${link}.title`)}</h3>
              <p className="mt-2 leading-relaxed text-muted">{t(`chain.${link}.text`)}</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
