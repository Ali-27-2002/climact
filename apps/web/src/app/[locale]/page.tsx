import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Glyph, Tablet } from '@/components/art';
import { Link, type Locale } from '@/i18n/routing';

const repository = 'https://github.com/ali-almohsen/raqim';
const parts = [
  ['climate', 'bg-rain/15 text-rain'],
  ['forms', 'bg-sun text-dusk'],
  ['plan', 'bg-clay/15 text-clay'],
] as const;
const links = ['report', 'indicator', 'submission', 'site'] as const;

export default async function HomePage({ params }: PageProps<'/[locale]'>) {
  setRequestLocale((await params).locale as Locale);
  const t = await getTranslations('home');

  return (
    <>
      <section className="on-night bleed grid items-center gap-x-10 bg-night pt-12 text-foam [--bleed:var(--night)] md:grid-cols-[1.1fr_1fr] md:pt-16">
        <div className="pb-4 md:pb-16">
          <h1 className="text-4xl leading-snug font-semibold text-balance sm:text-6xl sm:leading-tight">{t('title')}</h1>
          <p className="mt-6 text-lg leading-relaxed">{t('intro')}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/sign-up" className="rounded-lg bg-sun px-6 py-3.5 font-semibold text-dusk hover:bg-foam">
              {t('start')}
            </Link>
            <a href={repository} className="rounded-lg border-2 border-foam/50 px-6 py-3 font-semibold hover:border-sun hover:text-sun">
              {t('source')}
            </a>
          </div>
          <p className="mt-6 leading-relaxed text-sun">{t('status')}</p>
        </div>
        <Tablet className="mx-auto w-full max-w-md pb-8 md:max-w-none" />
      </section>

      <section className="py-16">
        <h2 className="font-display text-3xl leading-relaxed font-semibold text-balance sm:text-4xl">{t('parts.title')}</h2>
        <ul className="mt-8 grid gap-10 md:grid-cols-3">
          {parts.map(([part, tone]) => (
            <li key={part}>
              <Glyph shape={part} className={`size-14 rounded-xl p-3 ${tone}`} />
              <h3 className="mt-4 text-xl font-semibold">{t(`parts.${part}.title`)}</h3>
              <p className="mt-2 leading-relaxed text-muted">{t(`parts.${part}.text`)}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* A real sequence: each step rests on the next. */}
      <section aria-labelledby="chain" className="bleed bg-surface py-16 [--bleed:var(--surface)]">
        <h2 id="chain" className="font-display text-3xl leading-relaxed font-semibold text-balance sm:text-4xl">
          {t('chain.title')}
        </h2>
        <ol className="mt-10 grid gap-8 md:grid-cols-4 md:gap-0">
          {links.map((link) => (
            <li key={link} className="relative border-s-4 border-sun ps-6 md:border-s-0 md:border-t-4 md:ps-0 md:pe-6 md:pt-6">
              <span aria-hidden="true" className="absolute -start-3 top-1 size-5 rounded-full border-4 border-surface bg-river md:start-0 md:-top-3" />
              <h3 className="text-lg font-semibold">{t(`chain.${link}.title`)}</h3>
              <p className="mt-2 leading-relaxed text-muted">{t(`chain.${link}.text`)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="max-w-2xl pt-16">
        <h2 className="font-display text-3xl leading-relaxed font-semibold text-balance sm:text-4xl">{t('open.title')}</h2>
        <p className="mt-4 text-lg leading-relaxed text-muted">{t('open.text')}</p>
        <p className="mt-4 flex flex-wrap gap-x-6">
          <a href={`${repository}/blob/main/CONTRIBUTING.md`} className="py-2 link">{t('open.contribute')}</a>
          <a href={`${repository}/blob/main/docs/08-installation.md`} className="py-2 link">{t('open.install')}</a>
        </p>
      </section>
    </>
  );
}
