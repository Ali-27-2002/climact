import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { type ClimateRecord, fullCitation } from '@/lib/climate-rules';

/** The only way to show a climate figure: with its kind, its grid, whether it may change, and its source. */
export function ClimateValue({ record }: { record: ClimateRecord }) {
  const t = useTranslations('climate');
  const format = useFormatter();
  const locale = useLocale();
  const own = (one: string, arabic: string | null) => (locale === 'ar' && arabic) || one;
  const day = (date: string) => format.dateTime(new Date(date), { dateStyle: 'long', timeZone: 'UTC' });
  const fetched = format.dateTime(new Date(record.retrieved_at), { dateStyle: 'long' });
  const link = 'link';
  const facts = [
    [t('cite.source'), <a key="s" href={record.homepage_url} className={link}><bdi>{record.source_name} · {record.provider}</bdi></a>],
    [t('cite.dataset'), <bdi key="d">{record.dataset_name}</bdi>],
    [t('cite.area'), t('cite.areaText', { name: own(record.area_name, record.area_name_ar), version: record.boundary_version })],
    [t('cite.period'), `${day(record.period_start)} – ${day(record.period_end)}`],
    [t('cite.method'), `${own(record.methodology_name, record.methodology_name_ar)} (${t('cite.version', { version: record.methodology_version })}). ${own(record.methodology_description, record.methodology_description_ar)}`],
    [t('cite.kind'), `${t(`kinds.${record.data_kind}`)}. ${t(`kindsText.${record.data_kind}`)}`],
    [t('cite.resolution'), <bdi key="r" dir="ltr">{record.spatial_resolution}</bdi>],
    ...(record.coverage === null ? [] : [[t('cite.coverage'), format.number(record.coverage, { style: 'percent' })]]),
    [t('cite.retrieved'), fetched],
    [t('cite.citation'), <bdi key="c">{fullCitation(record, fetched)}</bdi>],
    [t('cite.licence'), <a key="l" href={record.licence_url} className={link}><bdi>{record.licence}</bdi></a>],
  ] as const;
  return (
    <div className={`card border-t-8 ${record.unit === '°C' ? 'border-t-heat' : 'border-t-rain'}`}>
      <p className="text-muted">{own(record.indicator_name, record.indicator_name_ar)}</p>
      {record.value === null ? (
        <p className="mt-1">
          <strong>{t('gap')}.</strong> {t(`gaps.${record.missing_reason!}`)}
        </p>
      ) : (
        <p className="mt-1 font-display text-4xl font-semibold">
          <bdi dir="ltr">
            {format.number(record.value, { maximumFractionDigits: record.unit === '%' ? 0 : 1 })} {record.unit}
          </bdi>
        </p>
      )}
      <p className="mt-2 text-sm leading-relaxed text-muted">
        {t(`kinds.${record.data_kind}`)} · {t(`finality.${record.finality}`)} · <bdi>{record.source_name}</bdi>
        <br />
        {t('grid', { resolution: `\u2066${record.spatial_resolution}\u2069` })}
      </p>
      <details className="mt-2">
        <summary className="cursor-pointer py-2 text-river">
          {t('cite.open')}
          <span className="sr-only"> {own(record.indicator_name, record.indicator_name_ar)}</span>
        </summary>
        <dl className="mt-2 grid gap-3 leading-relaxed">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="font-semibold">{label}</dt>
              <dd className="wrap-anywhere text-muted">{value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
