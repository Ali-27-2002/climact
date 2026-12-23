import { type Answer, answerProblems, isPlace, labelIn, type Question, visibleQuestions } from '@climact/forms';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { LatePhoto } from '@/components/fill-form';
import { Link } from '@/i18n/routing';
import { displayName } from '@/lib/organization-rules';
import { loadSubmission } from '@/lib/submissions';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('submissions'))('one') };
}

export default async function SubmissionPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/submissions/[submission]'>) {
  const { locale, slug, project, submission: id } = await params;
  const { organization, submission, definition, answers, arrived } = await loadSubmission(locale, slug, project, id);
  const t = await getTranslations('submissions');
  const f = await getTranslations('forms');
  const format = await getFormatter();
  const here = `/o/${slug}/projects/${project}/submissions`;
  const moment = (time: string) =>
    format.dateTime(new Date(time), { dateStyle: 'long', timeStyle: 'short', timeZone: organization.timezone });
  // The site does not store such answers; another program might.
  const problems = answerProblems(definition, answers);

  const facts: [string, ReactNode][] = [
    [t('collector'), <bdi key="collector">{submission.collector ?? t('nobody')}</bdi>],
    [t('collectedAt'), moment(submission.collected_at)],
    [t('receivedAt'), moment(submission.received_at)],
    [t('site'), submission.site ? <bdi key="site">{`${submission.site.code} · ${displayName(submission.site, locale)}`}</bdi> : t('noSite')],
    [t('version'), <bdi key="version">{submission.version.version}</bdi>],
  ];

  function show(q: Question, answer: Answer | undefined): ReactNode {
    if (answer === undefined) return <span className="font-normal text-muted">{t('noAnswer')}</span>;
    if (isPlace(answer))
      return (
        <>
          <bdi dir="ltr">{`${answer.latitude}, ${answer.longitude}`}</bdi>
          <span className="block font-normal text-muted">
            {answer.source === 'device' ? f('place.measured', { metres: answer.accuracy }) : t('typedPlace')}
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
                  {submission.own && <LatePhoto slug={slug} project={project} submission={id} question={q.key} photo={photo} number={index + 1} />}
                </>
              )}
            </li>
          ))}
        </ul>
      );
    if (q.type === 'date' && !problems[q.key]) return format.dateTime(new Date(String(answer)), { dateStyle: 'long', timeZone: 'UTC' });
    return values.map((value, index) => {
      const option = q.options.find(({ key }) => key === value);
      return (
        <span key={index} className="block">
          <bdi>{option ? labelIn(option.label, locale) : value}</bdi>
        </span>
      );
    });
  }

  return (
    <div className="max-w-2xl py-10">
      <Link href={here} className="inline-block py-2 text-river underline underline-offset-4">
        {t('title')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold wrap-anywhere">
        <bdi>{displayName(submission.version, locale)}</bdi>
      </h1>
      <dl className="mt-6 grid gap-5 rounded-lg border border-line bg-surface p-5 sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="mt-1 font-semibold wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      <h2 className="mt-10 text-xl font-semibold">{t('answers')}</h2>
      <dl className="mt-5 grid gap-6">
        {visibleQuestions(definition, answers).map((q) => (
          <div key={q.key} className="border-t border-line pt-4">
            <dt className="wrap-anywhere text-muted">
              <bdi>{labelIn(q.label, locale)}</bdi>
              {q.personal && ` · ${f('personal')}`}
            </dt>
            <dd className="mt-1 font-semibold wrap-anywhere">
              {show(q, answers[q.key])}
              {problems[q.key] && <span className="block font-normal text-alarm">{t('doubtful')}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
