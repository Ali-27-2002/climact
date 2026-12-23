import { notFound } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import { loadOrganization } from './organizations';
import type { ProjectStatus } from './project-rules';
import { requireUser } from './supabase';

export type Project = {
  id: string;
  code: string;
  name: string;
  name_ar: string | null;
  description: string | null;
  status: ProjectStatus;
  start_date: string | null;
  end_date: string | null;
  funder: string | null;
  budget_amount: number | null;
  budget_currency: string | null;
  require_independent_review: boolean;
};

/** One project and what this person may do in it. One they may not open looks like one that does not exist. */
export const loadProject = cache(async (locale: string, slug: string, id: string) => {
  const { organization, can: canInOrganization } = await loadOrganization(locale, slug);
  if (!z.uuid().safeParse(id).success) notFound();
  const { supabase } = await requireUser(locale);
  const [project, permissions] = await Promise.all([
    supabase
      .from('projects')
      .select('id,code,name,name_ar,description,status,start_date,end_date,funder,budget_amount,budget_currency,require_independent_review')
      .eq('organization_id', organization.id)
      .eq('id', id)
      .maybeSingle<Project>(),
    supabase.rpc('my_project_permissions', { p_project: id }),
  ]);
  const error = project.error ?? permissions.error;
  if (error) throw new Error(`project could not be read: ${error.code}`);
  if (!project.data) notFound();
  const granted = new Set(permissions.data as string[]);
  return { organization, project: project.data, can: (permission: string) => granted.has(permission), canInOrganization };
});
