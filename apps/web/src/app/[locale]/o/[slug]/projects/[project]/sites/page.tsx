import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SiteMap } from '@/components/site-map';
import { Link } from '@/i18n/routing';
import { readCountry } from '@/lib/country-bounds';
import { displayName } from '@/lib/organization-rules';
import { loadProject } from '@/lib/projects';
import { type Site, siteColumns } from '@/lib/sites';
import { requireUser } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('sites'))('title') };
}

export default async function SitesPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/sites'>) {
  const { locale, slug, project: id } = await params;
  const { organization, project, can } = await loadProject(locale, slug, id);
  const { supabase } = await requireUser(locale);
  const { data, error } = await supabase.from('sites').select(siteColumns).eq('project_id', project.id).order('code').returns<Site[]>();
  if (error) throw new Error(`sites could not be read: ${error.code}`);
  const t = await getTranslations('sites');
  const here = `/o/${slug}/projects/${id}`;
  const active = data.filter(({ archived_at }) => !archived_at);
  const archived = data.filter(({ archived_at }) => archived_at);

  const list = (sites: Site[]) => (
    <ul className="mt-6 grid gap-4">
      {sites.map((site) => (
        <li key={site.id} className="card">
          <p className="text-lg font-semibold wrap-anywhere">
            <bdi>{displayName(site, locale)}</bdi>
          </p>
          <p className="mt-1 wrap-anywhere text-muted">
            <bdi>{site.code}</bdi> · {t(`kinds.${site.geom.type}`)}
            {site.geom.type === 'Point' && (
              <>
                {' '}
                · <bdi dir="ltr">{`${site.geom.coordinates[1]}, ${site.geom.coordinates[0]}`}</bdi>
              </>
            )}
          </p>
          {site.location_sensitivity === 'restricted' && <p className="mt-1 text-alarm">{t('restricted')}</p>}
          {can('site.write') && (
            <Link href={`${here}/sites/${site.id}`} className="mt-1 inline-block py-2 link">
              {t('edit.link')}
              <span className="sr-only"> {displayName(site, locale)}</span>
            </Link>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="max-w-3xl py-10">
      <Link href={here} className="inline-block py-2 link">
        <bdi>{displayName(project, locale)}</bdi>
      </Link>
      <h1 className="mt-3 text-4xl leading-snug font-semibold">{t('title')}</h1>
      {can('site.write') && (
        <Link href={`${here}/sites/new`} className="mt-6 inline-block button">
          {t('create.title')}
        </Link>
      )}
      {active.length ? (
        <>
          <div className="mt-8">
            <SiteMap
              country={readCountry(organization.country_code)}
              sites={active.map((site) => ({
                name: displayName(site, locale),
                restricted: site.location_sensitivity === 'restricted',
                shape: site.geom,
              }))}
            />
          </div>
          {list(active)}
        </>
      ) : (
        <p className="mt-8 leading-relaxed text-muted">{t('none')}</p>
      )}
      {archived.length > 0 && (
        <details className="mt-8">
          <summary className="cursor-pointer py-2 text-river">{t('archived', { count: archived.length })}</summary>
          {list(archived)}
        </details>
      )}
    </div>
  );
}
