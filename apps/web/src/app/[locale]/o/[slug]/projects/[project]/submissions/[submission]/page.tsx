import { type Answer, answerProblems, type Answers, isPlace, labelIn, type Question, visibleQuestions } from '@climact/forms';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { LatePhoto } from '@/components/fill-form';
import { ReviewForm } from '@/components/review-form';
import { Link } from '@/i18n/routing';
import { displayName } from '@/lib/organization-rules';
import { loadSubmission } from '@/lib/submissions';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('submissions'))('one') };
}

export default async function SubmissionPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/submissions/[submission]'>) {
  const { locale, slug, project, submission: id } = await params;
  const { organization, project: { require_independent_review }, can, submission, definition, answers, arrived, earlier } = await loadSubmission(locale, slug, project, id);
  const t = await getTranslations('submissions');
  const f = await getTranslations('forms');
  const format = await getFormatter();
  const here = `/o/${slug}/projects/${project}/submissions`;
  const moment = (time: string) =>
    format.dateTime(new Date(time), { dateStyle: 'long', timeStyle: 'short', timeZone: organization.timezone });
  const { status } = submission;
  const open = status === 'submitted' || status === 'returned';
  const photos = visibleQuestions(definition, answers).flatMap(({ key, type }) => (type === 'photo' ? [answers[key] ?? []].flat() : []));
  const missing = photos.filter((photo) => !arrived.has(String(photo))).length;

  const { imported_from: file } = submission;
  const facts: [string, ReactNode][] = [
    ...(file ? [[t('file'), <bdi key="file">{file}</bdi>] as [string, ReactNode]] : []),
    [t(file ? 'importedBy' : 'collector'), <bdi key="collector">{submission.collector ?? t(submission.collected_by ? 'outside' : 'nobody')}</bdi>],
    [t(file ? 'collectedAtFile' : 'collectedAt'), moment(submission.collected_at)],
    [t('receivedAt'), moment(submission.received_at)],
    [t('site'), submission.site ? <bdi key="site">{`${submission.site.code} · ${displayName(submission.site, locale)}`}</bdi> : t('noSite')],
    [t('version'), <bdi key="version">{submission.version.version}</bdi>],
  ];

  function show(q: Question, answer: Answer | undefined, current: boolean, wrong: boolean): ReactNode {
    if (answer === undefined) return <span className="font-normal text-muted">{t('noAnswer')}</span>;
    if (isPlace(answer))
      return (
        <>
          <bdi dir="ltr">{`${answer.latitude}, ${answer.longitude}`}</bdi>
          <span className="block font-normal text-muted">
            {answer.source === 'device' && !file ? f('place.measured', { metres: answer.accuracy }) : t(file ? 'filePlace' : 'typedPlace')}
          </span>
        </>
      );
    const values = [answer].flat();
    if (q.type === 'photo')
      return (
        <ul className="grid gap-3 sm:grid-cols-2">
          {values.map((photo, index) => (
            <li key={photo} className="font-normal">
              {arrived.has(photo) ? (
                // eslint-disable-next-line @next/next/no-img-element -- opened for this reader alone, so no shared copy may be made
                <img
                  src={`/${locale}${here}/${id}/photos/${photo}`}
                  alt={f('photos.alt', { number: index + 1, question: labelIn(q.label, locale) })}
                  loading="lazy"
                  className="w-full rounded-md border border-line"
                />
              ) : (
                <>
                  <p className="border-s-4 border-alarm ps-4 leading-relaxed">{t('photoMissing', { number: index + 1 })}</p>
                  {current && open && submission.own && can('submission.create') && <LatePhoto slug={slug} project={project} submission={id} question={q.key} photo={photo} number={index + 1} />}
                </>
              )}
            </li>
          ))}
        </ul>
      );
    if (q.type === 'date' && !wrong) return format.dateTime(new Date(String(answer)), { dateStyle: 'long', timeZone: 'UTC' });
    return values.map((value, index) => {
      const option = q.options.find(({ key }) => key === value);
      return (
        <span key={index} className="block">
          <bdi>{option ? labelIn(option.label, locale) : value}</bdi>
        </span>
      );
    });
  }

  /** Answers with their questions. The current ones are marked where the last correction changed them. */
  function list(shown: Answers, current: boolean) {
    // The site does not store such answers; another program might.
    const problems = answerProblems(definition, shown);
    const before = current ? earlier[0]?.answers : undefined;
    return (
      <dl className="mt-5 grid gap-6">
        {visibleQuestions(definition, shown).map((q) => (
          <div key={q.key} className="border-t border-line pt-4">
            <dt className="wrap-anywhere text-muted">
              <bdi>{labelIn(q.label, locale)}</bdi>
              {q.personal && ` · ${f('personal')}`}
            </dt>
            <dd className="mt-1 font-semibold wrap-anywhere">
              {show(q, shown[q.key], current, !!problems[q.key])}
              {problems[q.key] && <span className="block font-normal text-alarm">{t('doubtful')}</span>}
              {before && JSON.stringify(before[q.key]) !== JSON.stringify(shown[q.key]) && (
                <span className="block font-normal text-muted">{t('corrected')}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  /** Who decided, when and why. */
  const decided = ({ reviewer, reviewed_by, reviewed_at, review_note }: Pick<(typeof earlier)[number], 'reviewer' | 'reviewed_by' | 'reviewed_at' | 'review_note'>) =>
    reviewed_at && (
      <>
        <p className="mt-1 text-muted">
          <bdi>{reviewer ?? t(reviewed_by ? 'outside' : 'nobody')}</bdi> · {moment(reviewed_at)}
        </p>
        {review_note && (
          <p dir="auto" className="mt-3 leading-relaxed whitespace-pre-wrap wrap-anywhere">
            {review_note}
          </p>
        )}
      </>
    );

  return (
    <div className="max-w-2xl py-10">
      <Link href={here} className="inline-block py-2 text-river underline underline-offset-4">
        {t('title')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold wrap-anywhere">
        <bdi>{displayName(submission.version, locale)}</bdi>
      </h1>
      <div className={`mt-6 border-s-4 ps-4 ${status === 'approved' ? 'border-river' : status === 'submitted' ? 'border-line' : 'border-alarm'}`}>
        <p className="font-semibold">{t(`statuses.${status}`)}</p>
        {decided(submission)}
        {status === 'returned' && submission.own && can('submission.create') && (
          <Link href={`${here}/${id}/correct`} className="mt-4 inline-block rounded-md bg-river px-5 py-3 font-semibold text-ground">
            {t('correct')}
          </Link>
        )}
      </div>
      <dl className="mt-6 grid gap-5 rounded-lg border border-line bg-surface p-5 sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="mt-1 font-semibold wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      <h2 className="mt-10 text-xl font-semibold">{t('answers')}</h2>
      {list(answers, true)}
      {earlier.length > 0 && (
        <section className="mt-10 border-t border-line pt-8">
          <h2 className="text-xl font-semibold">{t('earlier')}</h2>
          {earlier.map((before) => (
            <details key={before.revision} className="mt-4 rounded-lg border border-line bg-surface p-5">
              <summary className="cursor-pointer text-river">{t('replaced', { date: moment(before.replaced_at) })}</summary>
              <p className="mt-4 font-semibold">{t('statuses.returned')}</p>
              {decided(before)}
              <p className="mt-4 text-muted">
                {t('site')}: <bdi>{before.site ? `${before.site.code} · ${displayName(before.site, locale)}` : t('noSite')}</bdi>
              </p>
              {list(before.answers, false)}
            </details>
          ))}
        </section>
      )}
      {can('submission.review') &&
        (submission.own && require_independent_review ? (
          <p className="mt-10 border-t border-line pt-8 leading-relaxed text-muted">{t('review.own')}</p>
        ) : (
          <ReviewForm submission={id} revision={submission.revision} status={status} missing={open ? missing : 0} />
        ))}
    </div>
  );
}
