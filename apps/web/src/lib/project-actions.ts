'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ZodError } from 'zod';
import { localeOf } from './form-locale';
import { logFailure } from './log-failure';
import { loadOrganization } from './organizations';
import { type ProjectField, type ProjectFormState, projectSchema, teamAddition, teamChange, type TeamState } from './project-rules';
import { loadProject } from './projects';
import { requireUser } from './supabase';

const refresh = () => revalidatePath('/[locale]/o/[slug]', 'layout');
const text = (form: FormData, name: string) => String(form.get(name) ?? '');

const typed = (form: FormData) =>
  Object.fromEntries([...form].filter(([, value]) => typeof value === 'string')) as ProjectFormState['values'];
const invalid = (error: ZodError, form: FormData): ProjectFormState => ({
  status: 'error',
  fields: [...new Set(error.issues.map((issue) => issue.path[0] as ProjectField))],
  values: typed(form),
});

function failed(step: string, code: string, form: FormData): ProjectFormState {
  if (code === '42501') return { status: 'error', problem: 'denied', values: typed(form) };
  if (code === '23505') return { status: 'error', problem: 'codeTaken', fields: ['code'], values: typed(form) };
  void logFailure('project_failed', step, { code });
  return { status: 'error', problem: 'unavailable', values: typed(form) };
}

export async function createProject(_: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const locale = localeOf(form);
  const { supabase, user } = await requireUser(locale);
  const input = projectSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return invalid(input.error, form);
  const { organization } = await loadOrganization(locale, text(form, 'slug'));
  const { data, error } = await supabase
    .from('projects')
    .insert({ ...input.data, organization_id: organization.id, created_by: user.id })
    .select('id')
    .single();
  if (error) return failed('create', error.code, form);
  refresh();
  redirect(`/${locale}/o/${organization.slug}/projects/${data.id}`);
}

export async function updateProject(_: ProjectFormState, form: FormData): Promise<ProjectFormState> {
  const locale = localeOf(form);
  const { supabase } = await requireUser(locale);
  const input = projectSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return invalid(input.error, form);
  const { project } = await loadProject(locale, text(form, 'slug'), text(form, 'project'));
  const { data, error } = await supabase.from('projects').update(input.data).eq('id', project.id).select('id');
  if (error) return failed('update', error.code, form);
  if (!data.length) return failed('update', '42501', form);
  refresh();
  return { status: 'saved' };
}

/** Whether people may review what they entered themselves. For owners and admins of the organization. */
export async function setIndependentReview(_: TeamState, form: FormData): Promise<TeamState> {
  const locale = localeOf(form);
  const { supabase } = await requireUser(locale);
  const { project } = await loadProject(locale, text(form, 'slug'), text(form, 'project'));
  const { error } = await supabase.rpc('set_independent_review', { p_project: project.id, p_required: form.get('rule') === 'on' });
  if (error?.code === 'P0002') return { problem: 'denied' };
  if (error) return teamFailed('independent_review', error.code);
  refresh();
  return {};
}

function teamFailed(step: string, code: string): TeamState {
  if (code === '42501') return { problem: 'denied' };
  void logFailure('team_failed', step, { code });
  return { problem: 'unavailable' };
}

export async function addToTeam(_: TeamState, form: FormData): Promise<TeamState> {
  const locale = localeOf(form);
  const { supabase } = await requireUser(locale);
  const input = teamAddition.safeParse(Object.fromEntries(form));
  if (!input.success) return { problem: 'unavailable' };
  const { organization, project } = await loadProject(locale, text(form, 'slug'), text(form, 'project'));
  const { error } = await supabase
    .from('project_members')
    .insert({ organization_id: organization.id, project_id: project.id, user_id: input.data.user, role: input.data.role });
  // Someone else added the same person a moment ago: the refreshed page shows them.
  if (error && error.code !== '23505') return teamFailed('add', error.code);
  refresh();
  return {};
}

export async function changeTeam(_: TeamState, form: FormData): Promise<TeamState> {
  const locale = localeOf(form);
  const { supabase, user } = await requireUser(locale);
  const input = teamChange.safeParse(Object.fromEntries(form));
  if (!input.success) return { problem: 'unavailable' };
  const { organization, project } = await loadProject(locale, text(form, 'slug'), text(form, 'project'));
  const team = supabase.from('project_members');
  const change = input.data.do === 'remove' ? team.delete() : team.update({ role: input.data.role });
  const { data, error } = await change.eq('project_id', project.id).eq('user_id', input.data.user).select('user_id');
  if (error) return teamFailed(input.data.do, error.code);
  if (!data.length) return { problem: 'denied' };
  refresh();
  // Whoever removes themselves may no longer open this page.
  if (input.data.do === 'remove' && input.data.user === user.id) redirect(`/${locale}/o/${organization.slug}/projects`);
  return {};
}
