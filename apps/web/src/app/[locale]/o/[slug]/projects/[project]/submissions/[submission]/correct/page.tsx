import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { FillForm } from '@/components/fill-form';
import { Link } from '@/i18n/routing';
import { displayName } from '@/lib/organization-rules';
import { loadSiteChoices, loadSubmission } from '@/lib/submissions';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('submissions'))('correct') };
}

/** The same questions again, with the answers that were returned. */
export default async function CorrectPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/submissions/[submission]/correct'>) {
  const { locale, slug, project: projectId, submission: id } = await params;
  const { project, can, submission, definition, answers, arrived } = await loadSubmission(locale, slug, projectId, id);
  if (!submission.own || !can('submission.create')) notFound();
  const here = `/o/${slug}/projects/${project.id}/submissions/${id}`;
  // Corrected already, or decided otherwise meanwhile: the answers tell.
  if (submission.status !== 'returned') redirect(`/${locale}${here}`);
  const sites = await loadSiteChoices(locale, project.id, submission.site);
  const t = await getTranslations('submissions');
  const named = definition.questions.filter(({ type }) => type === 'photo').flatMap(({ key }) => [answers[key] ?? []].flat().map(String));
  return (
    <div className="max-w-2xl py-10">
      <Link href={here} className="inline-block py-2 text-river underline underline-offset-4">
        <bdi>{displayName(submission.version, locale)}</bdi>
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{t('correct')}</h1>
      <div className="mt-6 border-s-4 border-alarm ps-4">
        <p className="font-semibold">{t('reason')}</p>
        <p dir="auto" className="mt-1 leading-relaxed whitespace-pre-wrap wrap-anywhere">
          {submission.review_note}
        </p>
      </div>
      <FillForm
        slug={slug}
        project={project.id}
        version={submission.version.id}
        definition={definition}
        sites={sites}
        correction={{
          submission: id,
          revision: submission.revision,
          site: submission.site?.id ?? '',
          collectedAt: new Date(submission.collected_at).toISOString(),
          answers,
          photos: Object.fromEntries(named.map((photo) => [photo, arrived.has(photo) ? `/${locale}${here}/photos/${photo}` : null])),
        }}
      />
    </div>
  );
}
