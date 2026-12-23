'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { setIndependentReview } from '@/lib/project-actions';
import { reviewSubmission } from '@/lib/submission-actions';
import type { SubmissionStatus } from '@/lib/submission-rules';

const looks = {
  approved: 'bg-river text-ground',
  returned: 'border border-river text-river',
  rejected: 'border border-alarm text-alarm',
};

type Props = { submission: string; revision: number; status: SubmissionStatus; missing: number };

/** Sends along which answers and which decision were on the screen, so nothing is decided unseen. */
export function ReviewForm({ submission, revision, status, missing }: Props) {
  const t = useTranslations('submissions.review');
  const locale = useLocale();
  const [state, action, pending] = useActionState(reviewSubmission, {});
  const needed = state.problem === 'note';
  return (
    <section className="mt-10 border-t border-line pt-8">
      <h2 className="text-xl font-semibold">{t(status === 'submitted' ? 'title' : 'again')}</h2>
      <p className="mt-3 leading-relaxed text-muted">{t(status === 'submitted' ? 'text' : 'againText')}</p>
      {missing > 0 && <p className="mt-4 border-s-4 border-reed ps-4 leading-relaxed">{t('missing', { count: missing })}</p>}
      <form action={action} className="mt-5 grid gap-5">
        {Object.entries({ locale, submission, revision, status }).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <div className="grid gap-2">
          <label htmlFor="note" className="font-semibold">
            {t('note')}
          </label>
          <p id="note-help" className="leading-relaxed text-muted">
            {t(status === 'submitted' ? 'noteHelp' : 'noteAlways')}
          </p>
          <textarea
            id="note"
            name="note"
            rows={3}
            dir="auto"
            maxLength={2000}
            defaultValue={state.note}
            aria-invalid={needed}
            aria-describedby={needed ? 'note-help note-problem' : 'note-help'}
            className="w-full rounded-md border border-muted bg-surface px-3 py-3 text-start aria-[invalid=true]:border-alarm"
          />
        </div>
        {state.problem && (
          <p id={needed ? 'note-problem' : undefined} role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
            {t(`problems.${state.problem}`)}
          </p>
        )}
        <p role="status" className="empty:hidden">{state.saved && t('saved')}</p>
        <div className="flex flex-wrap gap-3">
          {(['approved', 'returned', 'rejected'] as const)
            .filter((decision) => decision !== status)
            .map((decision) => (
              <button
                key={decision}
                name="decision"
                value={decision}
                disabled={pending}
                className={`cursor-pointer rounded-md px-5 py-3 font-semibold disabled:cursor-wait disabled:opacity-70 ${looks[decision]}`}
              >
                {t(`decide.${decision}`)}
              </button>
            ))}
        </div>
      </form>
    </section>
  );
}

export function IndependentReview({ slug, project, on }: { slug: string; project: string; on: boolean }) {
  const t = useTranslations('projects.independentReview');
  const problems = useTranslations('projects.problems');
  const locale = useLocale();
  const [state, action, pending] = useActionState(setIndependentReview, {});
  return (
    <section className="mt-14 border-t border-line pt-8">
      <h2 className="text-xl font-semibold">{t('title')}</h2>
      <p className="mt-3 leading-relaxed text-muted">
        {t(on ? 'on' : 'off')}
      </p>
      {state.problem && (
        <p role="alert" className="mt-4 border-s-4 border-alarm ps-4 leading-relaxed">
          {problems(state.problem)}
        </p>
      )}
      <form action={action} className="mt-5">
        {Object.entries({ locale, slug, project }).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <button
          name="rule"
          value={on ? 'off' : 'on'}
          disabled={pending}
          className="cursor-pointer rounded-md border border-river px-5 py-3 font-semibold text-river disabled:cursor-wait disabled:opacity-70"
        >
          {t(on ? 'turnOff' : 'turnOn')}
        </button>
      </form>
    </section>
  );
}
