import { notFound } from 'next/navigation';
import { z } from 'zod';
import { loadProject } from './projects';
import type { Shape } from './site-rules';
import { requireUser } from './supabase';

export type Site = {
  id: string;
  code: string;
  name: string;
  name_ar: string | null;
  geom: Shape;
  location_sensitivity: 'normal' | 'restricted';
  archived_at: string | null;
};
export const siteColumns = 'id,code,name,name_ar,geom,location_sensitivity,archived_at';

/** One site of a project. One this person may not see looks like one that does not exist. */
export async function loadSite(locale: string, slug: string, project: string, id: string) {
  const loaded = await loadProject(locale, slug, project);
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase } = await requireUser(locale);
  const { data, error } = await supabase
    .from('sites')
    .select(siteColumns)
    .eq('project_id', loaded.project.id)
    .eq('id', id)
    .maybeSingle<Site>();
  if (error) throw new Error(`site could not be read: ${error.code}`);
  if (!data) notFound();
  return { ...loaded, site: data };
}
