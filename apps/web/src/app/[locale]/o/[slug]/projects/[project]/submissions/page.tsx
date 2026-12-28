import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { Link } from '@/i18n/routing';
import { displayName } from '@/lib/organization-rules';
import { statuses } from '@/lib/submission-rules';
import { loadSubmissions } from '@/lib/submissions';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('submissions'))('title') };
}

export default async function SubmissionsPage({ params, searchParams }: PageProps<'/[locale]/o/[slug]/projects/[project]/submissions'>) {
  const { locale, slug, project: id } = await params;
  const { before, status: asked } = await searchParams;
  const status = statuses.find((one) => one === asked);
  const older = z.iso.datetime({ offset: true }).safeParse(before).data;
  const { organization, project, can, submissions, more } = await loadSubmissions(locale, slug, id, status, older);
  const t = await getTranslations('submissions');
  const format = await getFormatter();
  const here = `/o/${slug}/projects/${id}`;
  const list = `${here}/submissions`;
  const address = (query: Record<string, string | undefined>) => {
    const text = new URLSearchParams(Object.entries(query).filter((pair): pair is [string, string] => !!pair[1])).toString();
    return text ? `${list}?${text}` : list;
  };
  return (
    <div className="max-w-2xl py-10">
      <Link href={`${here}/forms`} className="inline-block py-2 text-river underline underline-offset-4">
        {t('forms')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{t('title')}</h1>
      <p className="mt-3 leading-relaxed text-muted">
        <bdi>{displayName(project, locale)}</bdi> · {t(can('submission.read_all') ? 'textAll' : 'textOwn')}
      </p>
      <nav aria-label={t('filter')} className="mt-5 flex flex-wrap gap-x-6">
        {[undefined, ...statuses].map((one) => (
          <Link
            key={one ?? 'all'}
            href={address({ status: one })}
            aria-current={one === status ? 'page' : undefined}
            className="py-2 text-river underline underline-offset-4 aria-[current=page]:font-semibold aria-[current=page]:text-ink aria-[current=page]:no-underline"
          >
            {one ? t(`statuses.${one}`) : t('all')}
          </Link>
        ))}
      </nav>
      {!submissions.length && <p className="mt-8">{t(status ? 'noneSuch' : 'none')}</p>}
      <ul className="mt-8 grid gap-4">
        {submissions.map(({ id: submission, version, site, collector, collected_by, collected_at, status: state, imported_from }) => (
          <li key={submission} className="rounded-lg border border-line bg-surface p-5">
            <Link href={`${here}/submissions/${submission}`} className="font-semibold wrap-anywhere text-river underline underline-offset-4">
              <bdi>{displayName(version, locale)}</bdi> ·{' '}
              {format.dateTime(new Date(collected_at), { dateStyle: 'long', timeStyle: 'short', timeZone: organization.timezone })}
            </Link>
            <p className="mt-2">
              {t(`statuses.${state}`)}
              {imported_from && ` · ${t('imported')}`}
            </p>
            <p className="mt-1 wrap-anywhere text-muted">
              <bdi>{collector ?? t(collected_by ? 'outside' : 'nobody')}</bdi>
              {site && (
                <>
                  {' '}
                  · <bdi>{displayName(site, locale)}</bdi>
                </>
              )}
            </p>
          </li>
        ))}
      </ul>
      {(older || more) && (
        <nav aria-label={t('pages')} className="mt-8 flex flex-wrap gap-x-6">
          {older && (
            <Link href={address({ status })} className="py-2 text-river underline underline-offset-4">
              {t('newest')}
            </Link>
          )}
          {more && (
            <Link href={address({ status, before: submissions.at(-1)!.received_at })} className="py-2 text-river underline underline-offset-4">
              {t('older')}
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
