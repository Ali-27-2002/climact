'use client';

import { useLocale, useTranslations } from 'next-intl';
import Image from 'next/image';
import { useActionState } from 'react';
import type { TwoStepState } from '@/lib/auth-rules';

type Props = {
  action: (state: TwoStepState, form: FormData) => Promise<TwoStepState>;
  submit: string;
  /** Text of the first button, when a key has to be created before a code can be asked for. */
  start?: string;
  next?: string;
};

export function TwoStepForm({ action, submit, start, next }: Props) {
  const t = useTranslations('twoStep');
  const problems = useTranslations('auth.problems');
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(action, {});
  const { enrolment, problem } = state;
  const askCode = !start || enrolment;

  return (
    <form action={formAction} noValidate className="mt-8 grid gap-5">
      <input type="hidden" name="locale" value={locale} />
      {next && <input type="hidden" name="next" value={next} />}
      {enrolment && (
        <ol className="grid list-decimal gap-5 ps-5 leading-relaxed">
          <li>{t('install')}</li>
          <li>
            {t('scan')}
            {/* White in dark mode too, or the camera cannot read it. */}
            <Image src={enrolment.qr} alt={t('qr')} width={200} height={200} unoptimized className="mt-3 bg-white p-3" />
          </li>
          <li>
            {t('key')}
            <code dir="ltr" className="mt-2 block rounded-md border border-line bg-surface p-3 break-all select-all">
              {enrolment.secret}
            </code>
          </li>
          <li>{t('enter')}</li>
        </ol>
      )}
      {problem && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          {problems(problem)}
        </p>
      )}
      {askCode && (
        <div className="grid gap-2">
          <label htmlFor="code" className="font-semibold">
            {t('code')}
          </label>
          <input
            id="code"
            name="code"
            dir="ltr"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            aria-invalid={problem === 'code'}
            className="rounded-md border border-muted bg-surface px-3 py-3 text-start tracking-widest aria-[invalid=true]:border-alarm"
          />
        </div>
      )}
      <button
        disabled={pending}
        className="cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground disabled:cursor-wait disabled:opacity-70"
      >
        {askCode ? submit : start}
      </button>
    </form>
  );
}
