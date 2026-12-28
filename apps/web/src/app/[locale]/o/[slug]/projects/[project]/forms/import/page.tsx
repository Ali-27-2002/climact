import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { XlsFormImport } from '@/components/xlsform-import';
import { Link } from '@/i18n/routing';
import { loadProject } from '@/lib/projects';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('xlsform'))('title') };
}

export default async function ImportFormPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/forms/import'>) {
  const { locale, slug, project } = await params;
  const { can } = await loadProject(locale, slug, project);
  if (!can('form.write')) notFound();
  const t = await getTranslations('xlsform');
  const f = await getTranslations('forms');
  return (
    <section className="max-w-2xl py-10">
      <Link href={`/o/${slug}/projects/${project}/forms`} className="inline-block py-2 text-river underline underline-offset-4">
        {f('title')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{t('title')}</h1>
      <p className="mt-4 leading-relaxed text-muted">{t('text')}</p>
      <p className="mt-3 leading-relaxed text-muted">{t('where')}</p>
      <XlsFormImport slug={slug} project={project} />
    </section>
  );
}
