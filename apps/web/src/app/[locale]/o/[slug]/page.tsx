import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import { countryName } from '@/lib/country-names';
import { displayName, type kinds } from '@/lib/organization-rules';
import { loadOrganization } from '@/lib/organizations';
import { requireUser } from '@/lib/supabase';
import { openWork, workViews } from '@/lib/work';

type Props = PageProps<'/[locale]/o/[slug]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  return { title: displayName((await loadOrganization(locale, slug)).organization, locale) };
}

const tops = { projects: 'border-t-river', overdue: 'border-t-line', open: 'border-t-sun', mine: 'border-t-rain' };

export default async function OrganizationPage({ params }: Props) {
  const { locale, slug } = await params;
  const { organization, can } = await loadOrganization(locale, slug);
  if (!can('org.access')) return null;
  const { supabase, user } = await requireUser(locale);
  const projects = () => supabase.from('projects').select('id', { count: 'exact', head: true }).eq('organization_id', organization.id);
  const [all, active, ...work] = await Promise.all([
    projects(),
    projects().eq('status', 'active'),
    ...workViews.map((view) => openWork(supabase, organization.id, view, user.id)),
  ]);
  const failed = [all, active, ...work].find(({ error, count }) => error || count === null);
  // A number that could not be read is an error, never a zero.
  if (failed) throw new Error(`overview could not be read: ${failed.status}`);
  const numbers = [
    { name: 'projects' as const, count: active.count!, href: { pathname: `/o/${slug}/projects`, query: { status: 'active' } } },
    ...workViews.map((view, i) => ({ name: view, count: work[i]!.count!, href: { pathname: `/o/${slug}/work`, query: { show: view } } })),
  ];
  const t = await getTranslations('organizations');
  const w = await getTranslations('work');
  const p = await getTranslations('projects');
  const format = await getFormatter();

  return (
    <section className="py-10">
      <h1 className="text-4xl leading-snug font-semibold">
        <bdi>{displayName(organization, locale)}</bdi>
      </h1>
      <p className="mt-3 text-muted">
        {t(`kinds.${organization.kind as (typeof kinds)[number]}`)} · {countryName(organization.country_code, locale)}
      </p>
      {organization.description && (
        <p dir="auto" className="mt-6 max-w-2xl leading-relaxed whitespace-pre-line">
          {organization.description}
        </p>
      )}
      {organization.website && (
        <a
          href={organization.website}
          rel="noreferrer"
          className="mt-6 inline-block py-1 break-all link"
        >
          <bdi>{organization.website}</bdi>
        </a>
      )}

      <h2 className="mt-12 border-t border-line pt-8 text-xl font-semibold">{w('overview')}</h2>
      {all.count ? (
        <ul className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {numbers.map(({ name, count, href }) => (
            <li key={name}>
              <Link href={href} className={`grid h-full content-start gap-1 card border-t-8 hover:border-river ${name === 'overdue' && count ? 'border-t-alarm' : tops[name]}`}>
                <span className={`font-display text-5xl font-semibold ${name === 'overdue' && count ? 'text-alarm' : ''}`}>{format.number(count)}</span>
                <span className="link">{w(`numbers.${name}`)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 leading-relaxed text-muted">{p(can('project.create') ? 'none' : 'noneForYou')}</p>
      )}
    </section>
  );
}
