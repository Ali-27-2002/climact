import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { NewForm } from '@/components/form-controls';
import { Link } from '@/i18n/routing';
import { loadProject } from '@/lib/projects';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('forms'))('new') };
}

export default async function NewFormPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/forms/new'>) {
  const { locale, slug, project } = await params;
  const { can } = await loadProject(locale, slug, project);
  if (!can('form.write')) notFound();
  const t = await getTranslations('forms');
  return (
    <section className="max-w-2xl py-10">
      <Link href={`/o/${slug}/projects/${project}/forms`} className="inline-block py-2 text-river underline underline-offset-4">
        {t('title')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{t('new')}</h1>
      <NewForm slug={slug} project={project} />
    </section>
  );
}
