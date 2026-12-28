import { NextResponse } from 'next/server';
import { cleanFileName } from '@/lib/document-rules';
import { separators, writeCsv } from '@/lib/csv';
import { env } from '@/lib/env';
import { loadFormData, loadRows } from '@/lib/form-data';
import { writeMoment } from '@/lib/local-time';
import { logFailure } from '@/lib/log-failure';
import { displayName } from '@/lib/organization-rules';
import { allQuestions, csvRows, geoJsonOf, questionHeaders, tableOf } from '@/lib/table-rules';

/** The answers to a form as a file, or an empty table to fill in for an import. */
export async function GET(request: Request, { params }: RouteContext<'/[locale]/o/[slug]/projects/[project]/forms/[form]/data/file'>) {
  const { locale, slug, project, form } = await params;
  const loaded = await loadFormData(locale, slug, project, form);
  const { organization, asked, names, own, definition } = loaded;
  const query = new URL(request.url).searchParams;
  const kind = query.get('kind');
  const separator = query.get('separator') === 'semicolon' ? separators[1] : separators[0];
  const here = `${env().SITE_URL}/${locale}/o/${organization.slug}/projects/${loaded.project.id}`;
  const name = displayName({ name: loaded.shown!.name!, name_ar: loaded.shown!.name_ar }, locale);
  let text: string;
  if (kind === 'template') {
    const headers = questionHeaders(definition.questions, locale, names);
    const columns = definition.questions.flatMap(({ key, type }) => {
      if (type === 'photo') return [];
      return type === 'location' ? [own.latitude, own.longitude].map((part) => `${headers.get(key)} · ${part}`) : [headers.get(key)!];
    });
    text = writeCsv(csvRows([[own.collectedAt, own.siteCode, ...columns]]), separator);
  } else {
    let rows;
    try {
      rows = await loadRows(locale, loaded, query.get('which') !== 'all', kind === 'geojson', `${here}/submissions`);
    } catch (error) {
      await logFailure('export_failed', 'read', { code: error instanceof Error ? error.message.split(': ')[1] : undefined });
      return NextResponse.redirect(`${here}/forms/${loaded.form.id}/data?failed=yes`);
    }
    const options = {
      questions: allQuestions(asked.map((one) => one.definition)), locale, names, own, timeZone: organization.timezone, personal: query.get('personal') === 'yes',
    };
    if (kind === 'geojson') text = JSON.stringify(geoJsonOf(rows, options));
    else {
      const table = tableOf(rows, options);
      text = writeCsv(csvRows([table.headers, ...table.rows]), separator);
    }
  }
  const day = writeMoment(new Date().toISOString(), organization.timezone).slice(0, 10);
  const ending = kind === 'geojson' ? 'geojson' : 'csv';
  const file = `${cleanFileName(name).replace(/[\\/:*?"<>|]/g, '-').slice(0, 100)} ${kind === 'template' ? '' : day}`.trim();
  const encoded = encodeURIComponent(`${file}.${ending}`).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return new Response(inPieces(text), {
    headers: {
      'Content-Type': kind === 'geojson' ? 'application/geo+json; charset=utf-8' : 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="answers.${ending}"; filename*=UTF-8''${encoded}`,
      'Cache-Control': 'private, no-store',
    },
  });
}

/** The host limits the size of an answer that is sent in one go. */
function inPieces(text: string) {
  const bytes = new TextEncoder().encode(text);
  const size = 256 * 1024;
  let at = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(bytes.subarray(at, at + size));
      at += size;
      if (at >= bytes.length) controller.close();
    },
  });
}
