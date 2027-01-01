import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ProjectForm } from '@/components/project-form';
import { currencyOptions } from '@/lib/currency-names';
import { loadOrganization } from '@/lib/organizations';
import { createProject } from '@/lib/project-actions';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('projects'))('create.title') };
}

export default async function NewProjectPage({ params }: PageProps<'/[locale]/o/[slug]/projects/new'>) {
  const { locale, slug } = await params;
  const { can } = await loadOrganization(locale, slug);
  if (!can('project.create')) notFound();
  const t = await getTranslations('projects');
  return (
    <section className="max-w-md py-10">
      <h1 className="text-4xl leading-snug font-semibold">{t('create.title')}</h1>
      <p className="mt-4 leading-relaxed text-muted">{t('create.text')}</p>
      <ProjectForm
        action={createProject}
        submit={t('create.submit')}
        currencies={currencyOptions(locale)}
        slug={slug}
        initial={{ status: 'draft', budget_currency: 'USD' }}
      />
    </section>
  );
}
