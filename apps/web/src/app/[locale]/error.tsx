'use client';

import { useTranslations } from 'next-intl';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('error');
  return (
    <section className="py-20">
      <h1 className="text-3xl font-semibold">{t('title')}</h1>
      <p className="mt-4 text-muted">{t('text')}</p>
      {error.digest && <p className="mt-4 text-muted">{t('reference', { code: error.digest })}</p>}
      <button onClick={reset} className="mt-8 cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground">
        {t('retry')}
      </button>
    </section>
  );
}
