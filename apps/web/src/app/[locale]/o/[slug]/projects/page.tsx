import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import { displayName } from '@/lib/organization-rules';
import { loadOrganization } from '@/lib/organizations';
import { projectStatuses } from '@/lib/project-rules';
import type { Project } from '@/lib/projects';
import { requireUser } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('projects'))('title') };
}

export default async function ProjectsPage({ params, searchParams }: PageProps<'/[locale]/o/[slug]/projects'>) {
  const { locale, slug } = await params;
  const { organization, can } = await loadOrganization(locale, slug);
  if (!can('org.access')) return null;
  const { supabase } = await requireUser(locale);
  const asked = (await searchParams).status;
  const status = projectStatuses.find((name) => name === asked);
  const all = supabase.from('projects').select('id,code,name,name_ar,status,funder').eq('organization_id', organization.id);
  const { data, error } = await (status ? all.eq('status', status) : all)
    .order('code')
    .returns<Pick<Project, 'id' | 'code' | 'name' | 'name_ar' | 'status' | 'funder'>[]>();
  if (error) throw new Error(`projects could not be read: ${error.code}`);
  const t = await getTranslations('projects');

  return (
    <div className="max-w-2xl py-10">
      <h1 className="text-3xl font-semibold">{t('title')}</h1>
      {can('project.create') && (
        <Link
          href={`/o/${slug}/projects/new`}
          className="mt-6 inline-block rounded-md bg-river px-5 py-3 font-semibold text-ground"
        >
          {t('create.title')}
        </Link>
      )}
      {status && (
        <p role="status" className="mt-6 leading-relaxed">
          {t('filtered', { status: t(`statuses.${status}`), count: data.length })}{' '}
          <Link href={`/o/${slug}/projects`} className="inline-block py-2 text-river underline underline-offset-4">
            {t('back')}
          </Link>
        </p>
      )}
      {data.length === 0 && !status && (
        <p className="mt-8 leading-relaxed text-muted">{t(can('project.create') ? 'none' : 'noneForYou')}</p>
      )}
      <ul className="mt-8 grid gap-4">
        {data.map((project) => (
          <li key={project.id} className="rounded-lg border border-line bg-surface p-5">
            <Link
              href={`/o/${slug}/projects/${project.id}`}
              className="inline-block py-1 text-lg font-semibold wrap-anywhere text-river underline underline-offset-4"
            >
              <bdi>{displayName(project, locale)}</bdi>
            </Link>
            <p className="mt-1 wrap-anywhere text-muted">
              <bdi>{project.code}</bdi> · {t(`statuses.${project.status}`)}
              {project.funder && (
                <>
                  {' '}
                  · <bdi>{project.funder}</bdi>
                </>
              )}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
