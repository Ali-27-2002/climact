import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { SiteForm } from '@/components/site-form';
import { Link } from '@/i18n/routing';
import { loadProject } from '@/lib/projects';
import { createSite } from '@/lib/site-actions';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('sites'))('create.title') };
}

export default async function NewSitePage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/sites/new'>) {
  const { locale, slug, project } = await params;
  const { can } = await loadProject(locale, slug, project);
  if (!can('site.write')) notFound();
  const t = await getTranslations('sites');
  return (
    <section className="max-w-2xl py-10">
      <Link href={`/o/${slug}/projects/${project}/sites`} className="inline-block py-2 text-river underline underline-offset-4">
        {t('title')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{t('create.title')}</h1>
      <SiteForm action={createSite} submit={t('create.submit')} slug={slug} project={project} />
    </section>
  );
}
