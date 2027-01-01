import { getTranslations } from 'next-intl/server';
import { NextResponse } from 'next/server';
import { loadClimate } from '@/lib/climate';
import { fullCitation } from '@/lib/climate-rules';
import { asText, separators, writeCsv } from '@/lib/csv';
import { env } from '@/lib/env';
import { inPieces } from '@/lib/in-pieces';
import { logFailure } from '@/lib/log-failure';
import { loadSite } from '@/lib/sites';

const columns = ['place', 'indicator', 'start', 'end', 'value', 'unit', 'missing', 'status', 'kind', 'source', 'dataset', 'resolution', 'method', 'boundary', 'retrieved', 'citation', 'licence'] as const;

/** Every current value of a site. Source, method and citation stand in each row, so they survive copying. */
export async function GET(request: Request, { params }: RouteContext<'/[locale]/o/[slug]/projects/[project]/climate/file'>) {
  const { locale, slug, project } = await params;
  const query = new URL(request.url).searchParams;
  const { site } = await loadSite(locale, slug, project, query.get('site') ?? '');
  const t = await getTranslations({ locale, namespace: 'climate' });
  let records;
  try {
    records = await loadClimate(locale, project, site.id, '1900-01-01');
  } catch (error) {
    await logFailure('export_failed', 'read', { code: error instanceof Error ? error.message.split(': ')[1] : undefined });
    return NextResponse.redirect(`${env().SITE_URL}/${locale}/o/${slug}/projects/${project}/climate?site=${site.id}&failed=yes`);
  }
  const own = (one: string, arabic: string | null) => (locale === 'ar' && arabic) || one;
  const rows = records.map((one) => {
    const fetched = one.retrieved_at.slice(0, 10);
    return [
      asText(own(one.area_name, one.area_name_ar)), own(one.indicator_name, one.indicator_name_ar), one.period_start, one.period_end,
      one.value === null ? '' : String(one.value), one.unit, one.missing_reason ? t(`gaps.${one.missing_reason}`) : '', t(`finality.${one.finality}`),
      t(`kinds.${one.data_kind}`), one.source_name, one.dataset_name, one.spatial_resolution,
      `${own(one.methodology_name, one.methodology_name_ar)} (${one.methodology_version})`, one.boundary_version, fetched, fullCitation(one, fetched), one.licence,
    ];
  });
  const text = writeCsv([columns.map((one) => t(`columns.${one}`)), ...rows], query.get('separator') === 'semicolon' ? separators[1] : separators[0]);
  const code = site.code.replace(/[^\w-]/g, '_');
  return new Response(inPieces(text), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="climate-${code}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
