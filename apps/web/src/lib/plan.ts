import type { ActivityStatus, Priority, TaskStatus } from './plan-rules';
import { loadProject } from './projects';
import { requireUser } from './supabase';

export type Activity = {
  id: string;
  name: string;
  name_ar: string | null;
  status: ActivityStatus;
  completion: number;
  start_date: string | null;
  end_date: string | null;
  responsible_id: string | null;
};
export type Task = {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  due_date: string | null;
  assignee_id: string | null;
  activity_id: string | null;
  site_id: string | null;
};
type PlanSite = { id: string; code: string; name: string; name_ar: string | null; archived_at: string | null };

/** The plan of a project with the people and sites it mentions. Sites this person may not see are left out. */
export async function loadPlan(locale: string, slug: string, id: string) {
  const loaded = await loadProject(locale, slug, id);
  const { supabase, user } = await requireUser(locale);
  const of = (table: string, columns: string) => supabase.from(table).select(columns).eq('project_id', loaded.project.id);
  const [activities, tasks, team, sites, profiles, emails, overdue] = await Promise.all([
    of('activities', 'id,name,name_ar,status,completion,start_date,end_date,responsible_id').order('start_date').returns<Activity[]>(),
    of('tasks', 'id,title,description,status,priority,due_date,assignee_id,activity_id,site_id').order('due_date').returns<Task[]>(),
    of('project_members', 'user_id').order('created_at').returns<{ user_id: string }[]>(),
    of('sites', 'id,code,name,name_ar,archived_at').order('code').returns<PlanSite[]>(),
    supabase.from('profiles').select('id,full_name'),
    supabase.rpc('org_member_emails', { p_org: loaded.organization.id }),
    of('open_work', 'id').eq('overdue', true).returns<{ id: string }[]>(),
  ]);
  const error = activities.error ?? tasks.error ?? team.error ?? sites.error ?? profiles.error ?? emails.error ?? overdue.error;
  if (error) throw new Error(`plan could not be read: ${error.code}`);
  const names = new Map(profiles.data!.map((p) => [p.id as string, p.full_name as string]));
  const addresses = new Map((emails.data as { user_id: string; email: string }[]).map((e) => [e.user_id, e.email]));
  return {
    ...loaded,
    user,
    activities: activities.data!,
    tasks: tasks.data!,
    sites: sites.data!,
    overdue: new Set(overdue.data!.map((work) => work.id)),
    team: team.data!.map(({ user_id }) => ({ id: user_id, name: names.get(user_id) ?? '', email: addresses.get(user_id) })),
  };
}
