import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { DocumentControls, UploadForm } from '@/components/document-forms';
import { Link } from '@/i18n/routing';
import { displayName } from '@/lib/organization-rules';
import { loadProject } from '@/lib/projects';
import { requireUser } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('documents'))('title') };
}

type Document = { id: string; name: string; restricted: boolean; size_bytes: number | null; uploaded_at: string | null; uploaded_by: string | null };

export default async function DocumentsPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/documents'>) {
  const { locale, slug, project: id } = await params;
  const { organization, project, can } = await loadProject(locale, slug, id);
  const { supabase } = await requireUser(locale);
  const [documents, profiles] = await Promise.all([
    supabase
      .from('documents')
      .select('id,name,restricted,size_bytes,uploaded_at,uploaded_by')
      .eq('project_id', project.id)
      .order('uploaded_at', { ascending: false })
      .returns<Document[]>(),
    supabase.from('profiles').select('id,full_name'),
  ]);
  const error = documents.error ?? profiles.error;
  if (error) throw new Error(`documents could not be read: ${error.code}`);
  const t = await getTranslations('documents');
  const format = await getFormatter();
  const names = new Map(profiles.data!.map((p) => [p.id as string, p.full_name as string]));
  // An upload that broke off is no document.
  const arrived = documents.data!.filter(({ uploaded_at }) => uploaded_at);
  const size = (bytes: number) => {
    const [value, unit] = bytes < 1e6 ? [Math.max(1, Math.round(bytes / 1e3)), 'kilobyte'] : [bytes / 1e6, 'megabyte'];
    return format.number(value as number, { style: 'unit', unit: unit as string, maximumFractionDigits: 1 });
  };

  return (
    <div className="max-w-2xl py-10">
      <Link href={`/o/${slug}/projects/${id}`} className="inline-block py-2 text-river underline underline-offset-4">
        <bdi>{displayName(project, locale)}</bdi>
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{t('title')}</h1>
      {can('document.write') && <UploadForm slug={slug} project={project.id} present={arrived.map((document) => document.id)} />}
      {!arrived.length && <p className="mt-8 leading-relaxed text-muted">{t('none')}</p>}
      <ul className="mt-8 grid gap-4">
        {arrived.map((document) => (
          <li key={document.id} className="rounded-lg border border-line bg-surface p-5">
            {/* An ordinary link: nothing is fetched before someone asks for the file. */}
            <a
              href={`/${locale}/o/${slug}/projects/${id}/documents/${document.id}`}
              className="font-semibold wrap-anywhere text-river underline underline-offset-4"
            >
              <bdi>{document.name}</bdi>
            </a>
            <p className="mt-2 text-muted">
              <bdi>{size(document.size_bytes!)}</bdi> ·{' '}
              {format.dateTime(new Date(document.uploaded_at!), { dateStyle: 'long', timeZone: organization.timezone })}
              {names.get(document.uploaded_by ?? '') && (
                <>
                  {' '}
                  · <bdi>{names.get(document.uploaded_by!)}</bdi>
                </>
              )}
            </p>
            {document.restricted && <p className="mt-1 text-alarm">{t('restricted')}</p>}
            {can('document.write') && (
              <DocumentControls document={document.id} name={document.name} restricted={document.restricted} />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
