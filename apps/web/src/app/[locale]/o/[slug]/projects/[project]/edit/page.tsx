import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ProjectForm } from '@/components/project-form';
import { IndependentReview } from '@/components/review-form';
import { Link } from '@/i18n/routing';
import { currencyOptions } from '@/lib/currency-names';
import { displayName } from '@/lib/organization-rules';
import { updateProject } from '@/lib/project-actions';
import { loadProject } from '@/lib/projects';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('projects'))('edit.title') };
}

export default async function EditProjectPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/edit'>) {
  const { locale, slug, project: id } = await params;
  const { project, can, canInOrganization } = await loadProject(locale, slug, id);
  if (!can('project.update')) notFound();
  const t = await getTranslations('projects');
  return (
    <section className="max-w-md py-10">
      <h1 className="text-3xl font-semibold">{t('edit.title')}</h1>
      <Link href={`/o/${slug}/projects/${id}`} className="mt-3 inline-block py-2 text-river underline underline-offset-4">
        <bdi>{displayName(project, locale)}</bdi>
      </Link>
      <ProjectForm
        action={updateProject}
        submit={t('edit.submit')}
        currencies={currencyOptions(locale)}
        slug={slug}
        project={id}
        initial={{ ...project, budget_currency: project.budget_currency ?? 'USD' }}
      />
      {canInOrganization('org.update') && <IndependentReview slug={slug} project={id} on={project.require_independent_review} />}
    </section>
  );
}
