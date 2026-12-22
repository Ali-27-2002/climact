'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { localeOf } from './form-locale';
import { logFailure } from './log-failure';
import { ownTaskChange, type PlanField, type PlanFormState, type PlanKind, planSchemas, type TaskStatusState } from './plan-rules';
import { loadProject } from './projects';
import { requireUser } from './supabase';

const refresh = () => revalidatePath('/[locale]/o/[slug]', 'layout');
const text = (form: FormData, name: string) => String(form.get(name) ?? '');

/** Adds an activity or a task, or changes the one named by "id". */
async function save(kind: PlanKind, form: FormData): Promise<PlanFormState> {
  const locale = localeOf(form);
  const { supabase, user } = await requireUser(locale);
  const values = Object.fromEntries([...form].filter(([, value]) => typeof value === 'string')) as PlanFormState['values'];
  const input = planSchemas[kind].safeParse(Object.fromEntries(form));
  if (!input.success) return { fields: [...new Set(input.error.issues.map((issue) => issue.path[0] as PlanField))], values };
  const { organization, project } = await loadProject(locale, text(form, 'slug'), text(form, 'project'));
  const id = text(form, 'id');
  const rows = supabase.from(kind);
  const { data, error } = await (id
    ? rows.update(input.data).eq('project_id', project.id).eq('id', id).select('id')
    : rows.insert({ ...input.data, organization_id: organization.id, project_id: project.id, created_by: user.id }).select('id'));
  if (error?.code === '23503') return { problem: 'gone', values };
  if (error && error.code !== '42501') {
    void logFailure('plan_failed', id ? 'update' : 'create', { code: error.code });
    return { problem: 'unavailable', values };
  }
  if (error || !data.length) return { problem: 'denied', values };
  refresh();
  redirect(`/${locale}/o/${organization.slug}/projects/${project.id}/plan`);
}

export async function saveActivity(_: PlanFormState, form: FormData): Promise<PlanFormState> {
  return save('activities', form);
}
export async function saveTask(_: PlanFormState, form: FormData): Promise<PlanFormState> {
  return save('tasks', form);
}

/** An assignee reports on their own task. */
export async function setTaskStatus(_: TaskStatusState, form: FormData): Promise<TaskStatusState> {
  const { supabase } = await requireUser(localeOf(form));
  const input = ownTaskChange.safeParse(Object.fromEntries(form));
  if (!input.success) return { problem: 'unavailable' };
  const { error } = await supabase.rpc('set_task_status', { p_task: input.data.task, p_status: input.data.status });
  if (error?.code === 'P0002') return { problem: 'denied' };
  if (error) {
    void logFailure('plan_failed', 'status', { code: error.code });
    return { problem: 'unavailable' };
  }
  refresh();
  return {};
}
