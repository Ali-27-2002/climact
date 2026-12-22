'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { reportProblem } from '@/lib/report';

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations('error');
  // Errors of the server carry a code and are in its log already.
  const code = error instanceof Error && 'digest' in error ? String(error.digest) : undefined;
  useEffect(() => {
    if (!code) reportProblem(error);
  }, [code, error]);
  return (
    <section className="py-20">
      <h1 className="text-3xl font-semibold">{t('title')}</h1>
      <p className="mt-4 text-muted">{t('text')}</p>
      {code && <p className="mt-4 text-muted">{t('reference', { code })}</p>}
      <button onClick={() => retry()} className="mt-8 cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground">
        {t('retry')}
      </button>
    </section>
  );
}
