import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ClimateChart } from '@/components/climate-chart';
import { ClimateValue } from '@/components/climate-value';
import { Link } from '@/i18n/routing';
import { loadClimate } from '@/lib/climate';
import { byMonth, type ClimateRecord, type Indicator, readSpan, spans, startOf } from '@/lib/climate-rules';
import { displayName } from '@/lib/organization-rules';
import { loadProject } from '@/lib/projects';
import { type Site, siteColumns } from '@/lib/sites';
import { requireUser } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('climate'))('title') };
}

const groups = [
  ['rain', ['rainfall', 'rainfall_percent', 'rainfall_normal']],
  ['temperature', ['temperature_mean', 'temperature_max', 'temperature_min']],
] as const satisfies [string, Indicator[]][];

export default async function ClimatePage({ params, searchParams }: PageProps<'/[locale]/o/[slug]/projects/[project]/climate'>) {
  const { locale, slug, project: id } = await params;
  const query = await searchParams;
  const { project, can } = await loadProject(locale, slug, id);
  const { supabase } = await requireUser(locale);
  const { data: sites, error } = await supabase
    .from('sites').select(siteColumns).eq('project_id', project.id).is('archived_at', null).order('code').returns<Site[]>();
  if (error) throw new Error(`sites could not be read: ${error.code}`);
  const t = await getTranslations('climate');
  const s = await getTranslations('sites');
  const format = await getFormatter();
  const here = `/o/${slug}/projects/${id}`;
  const site = sites.find((one) => one.id === query.site) ?? sites[0];
  const span = readSpan(query.span);
  const records = site ? await loadClimate(locale, project.id, site.id, startOf(span, new Date().toISOString())) : [];
  const months = byMonth(records);
  const monthName = (month: string) => format.dateTime(new Date(month), { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const short = (one?: ClimateRecord) => (typeof one?.value === 'number' ? format.number(one.value, { maximumFractionDigits: one.unit === '%' ? 0 : 1 }) : '—');
  const nameOf = (one: ClimateRecord) => (locale === 'ar' ? one.indicator_name_ar : one.indicator_name);
  const select = 'mt-2 block w-full rounded-md border border-muted bg-surface px-3 py-3';

  return (
    <div className="max-w-3xl py-10">
      <Link href={here} className="inline-block py-2 text-river underline underline-offset-4">
        <bdi>{displayName(project, locale)}</bdi>
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{t('title')}</h1>
      <p className="mt-3 leading-relaxed text-muted">{t('text')}</p>
      {!site ? (
        <>
          <p className="mt-8 leading-relaxed">{t('noSites')}</p>
          {can('site.write') && (
            <Link href={`${here}/sites/new`} className="mt-4 inline-block rounded-md bg-river px-5 py-3 font-semibold text-ground">
              {s('create.title')}
            </Link>
          )}
        </>
      ) : (
        <>
          <form method="get" className="mt-8 grid gap-4 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
            <label className="min-w-0 font-semibold">
              {t('site')}
              <select name="site" defaultValue={site.id} className={`${select} font-normal`}>
                {sites.map((one) => (
                  <option key={one.id} value={one.id}>{`${one.code} · ${displayName(one, locale)}`}</option>
                ))}
              </select>
            </label>
            <label className="font-semibold">
              {t('span')}
              <select name="span" defaultValue={span} className={`${select} font-normal`}>
                {spans.map((one) => (
                  <option key={one} value={one}>{t(`spans.${one}`)}</option>
                ))}
              </select>
            </label>
            <button className="cursor-pointer rounded-md border border-river px-5 py-3 font-semibold text-river">{t('apply')}</button>
          </form>
          {months.length === 0 ? (
            <p className="mt-10 leading-relaxed">{t('none')}</p>
          ) : (
            <>
              <p className="mt-8 border-s-4 border-reed ps-4 leading-relaxed">{t('review')}</p>
              {groups.map(([kind, indicators]) => {
                const latest = months.findLast((month) => month[indicators[0]]);
                return (
                  <section key={kind} className="mt-12">
                    <h2 className="text-xl font-semibold">{t(`${kind}.title`)}</h2>
                    {latest ? (
                      <>
                        <p className="mt-2 text-muted">{t('latest', { month: monthName(latest.month) })}</p>
                        <div className="mt-4 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
                          {indicators.flatMap((one) => (latest[one] ? [<ClimateValue key={one} record={latest[one]} />] : []))}
                        </div>
                        <ClimateChart kind={kind} months={months} />
                        <details className="mt-3">
                          <summary className="cursor-pointer py-2 text-river">
                            {t('table')}
                            <span className="sr-only"> {t(`${kind}.title`)}</span>
                          </summary>
                          <div className="overflow-x-auto" tabIndex={0} role="group" aria-label={t(`${kind}.title`)}>
                            <table className="mt-2 w-full text-start tabular-nums">
                              <thead>
                                <tr className="border-b border-line text-muted">
                                  <th scope="col" className="py-2 pe-4 text-start font-normal">{t('month')}</th>
                                  {indicators.map((one) => (
                                    <th key={one} scope="col" className="py-2 pe-4 text-start font-normal">
                                      {latest[one] && <>{nameOf(latest[one])} (<bdi>{latest[one].unit}</bdi>)</>}
                                    </th>
                                  ))}
                                  <th scope="col" className="py-2 text-start font-normal">{t('status')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {months.toReversed().map((month) => (
                                  <tr key={month.month} className="border-b border-line">
                                    <th scope="row" className="py-2 pe-4 text-start font-normal whitespace-nowrap">{monthName(month.month)}</th>
                                    {indicators.map((one) => (
                                      <td key={one} className="py-2 pe-4" title={month[one]?.missing_reason ? t(`gaps.${month[one].missing_reason}`) : undefined}>{short(month[one])}</td>
                                    ))}
                                    <td className="py-2">{month[indicators[0]] ? t(`finality.${month[indicators[0]]!.finality}`) : t('gap')}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </details>
                      </>
                    ) : (
                      <p className="mt-3 text-muted">{t('noneOfKind')}</p>
                    )}
                  </section>
                );
              })}
              <section className="mt-12 border-t border-line pt-8">
                <h2 className="text-xl font-semibold">{t('export.title')}</h2>
                <p className="mt-3 leading-relaxed text-muted">{t('export.text')}</p>
                {query.failed && <p role="alert" className="mt-4 border-s-4 border-alarm ps-4 leading-relaxed">{t('export.failed')}</p>}
                <form method="get" action={`/${locale}${here}/climate/file`} className="mt-5 flex flex-wrap gap-3">
                  <input type="hidden" name="site" value={site.id} />
                  <button name="separator" value="comma" className="cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground">{t('export.csv')}</button>
                  <button name="separator" value="semicolon" className="cursor-pointer rounded-md border border-river px-5 py-3 font-semibold text-river">{t('export.semicolon')}</button>
                </form>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
