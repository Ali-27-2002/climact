'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { Link } from '@/i18n/routing';
import { setTwoStepRule } from '@/lib/two-step-actions';

export function TwoStepRule({ slug, on, ready }: { slug: string; on: boolean; ready: boolean }) {
  const t = useTranslations('twoStep.rule');
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(setTwoStepRule, {});

  return (
    <section className="mt-14 border-t border-line pt-8">
      <h2 className="text-xl font-semibold">{t('title')}</h2>
      <p className="mt-3 leading-relaxed text-muted">{t(on ? 'on' : 'off')}</p>
      {state.problem && (
        <p role="alert" className="mt-4 notice notice-alarm">
          {t(`problems.${state.problem}`)}
        </p>
      )}
      {on || ready ? (
        <form action={formAction} className="mt-5">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="slug" value={slug} />
          <button
            name="rule"
            value={on ? 'off' : 'on'}
            disabled={pending}
            className="cursor-pointer button-quiet disabled:cursor-wait disabled:opacity-70"
          >
            {t(on ? 'turnOff' : 'turnOn')}
          </button>
        </form>
      ) : (
        <p className="mt-4 leading-relaxed">
          {t('problems.needTwoStep')}{' '}
          <Link href="/account/two-step" className="link">
            {t('setUp')}
          </Link>
        </p>
      )}
    </section>
  );
}
