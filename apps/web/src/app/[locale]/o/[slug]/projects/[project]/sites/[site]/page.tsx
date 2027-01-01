import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ArchiveSite, SiteForm } from '@/components/site-form';
import { Link } from '@/i18n/routing';
import { readCountry } from '@/lib/country-bounds';
import { archiveSite, updateSite } from '@/lib/site-actions';
import { loadSite } from '@/lib/sites';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('sites'))('edit.title') };
}

export default async function EditSitePage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/sites/[site]'>) {
  const { locale, slug, project, site: id } = await params;
  const { organization, site, can } = await loadSite(locale, slug, project, id);
  if (!can('site.write')) notFound();
  const t = await getTranslations('sites');
  const where = { slug, project, site: id };
  return (
    <section className="max-w-2xl py-10">
      <Link href={`/o/${slug}/projects/${project}/sites`} className="inline-block py-2 link">
        {t('title')}
      </Link>
      <h1 className="mt-3 text-4xl leading-snug font-semibold">{t('edit.title')}</h1>
      <SiteForm
        action={updateSite}
        submit={t('edit.submit')}
        {...where}
        country={readCountry(organization.country_code)}
        initial={{
          code: site.code,
          name: site.name,
          name_ar: site.name_ar,
          restricted: site.location_sensitivity === 'restricted',
          shape: site.geom,
        }}
      />
      <ArchiveSite action={archiveSite} {...where} archived={!!site.archived_at} />
    </section>
  );
}
