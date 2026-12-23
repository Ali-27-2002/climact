import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { FillForm } from '@/components/fill-form';
import { Link } from '@/i18n/routing';
import { loadForm, newestPublished } from '@/lib/forms';
import { displayName } from '@/lib/organization-rules';
import { requireUser } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('submissions'))('fill') };
}

/** Always the newest published version. */
export default async function FillPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/forms/[form]/fill'>) {
  const { locale, slug, project: id, form: formId } = await params;
  const { project, can, form, shown, definition } = await loadForm(locale, slug, id, formId, newestPublished);
  if (!can('submission.create') || form.archived_at) notFound();
  const { supabase } = await requireUser(locale);
  const sites = await supabase
    .from('sites')
    .select('id,code,name,name_ar')
    .eq('project_id', project.id)
    .is('archived_at', null)
    .order('code')
    .returns<{ id: string; code: string; name: string; name_ar: string | null }[]>();
  if (sites.error) throw new Error(`sites could not be read: ${sites.error.code}`);
  const t = await getTranslations('forms');
  return (
    <div className="max-w-2xl py-10">
      <Link href={`/o/${slug}/projects/${id}/forms`} className="inline-block py-2 text-river underline underline-offset-4">
        {t('title')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold wrap-anywhere">
        <bdi>{displayName({ name: shown!.name!, name_ar: shown!.name_ar }, locale)}</bdi>
      </h1>
      <FillForm
        slug={slug}
        project={project.id}
        version={shown!.id}
        definition={definition}
        sites={sites.data.map((site) => ({ id: site.id, name: `${site.code} · ${displayName(site, locale)}` }))}
      />
    </div>
  );
}
