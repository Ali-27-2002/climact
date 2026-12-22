import type { requireUser } from './supabase';

export const workViews = ['overdue', 'open', 'mine'] as const;
export type WorkView = (typeof workViews)[number];

/**
 * Unfinished tasks and activities this person may see. The overview asks for the count alone, the list for the
 * rows, both through here, so a number always matches the list it opens. The database decides what is overdue.
 */
export function openWork(
  supabase: Awaited<ReturnType<typeof requireUser>>['supabase'],
  organization: string,
  view: WorkView,
  user: string,
  columns?: string,
) {
  const all = supabase
    .from('open_work')
    .select(columns ?? 'id', { count: 'exact', head: !columns })
    .eq('organization_id', organization);
  return view === 'overdue' ? all.eq('overdue', true) : view === 'mine' ? all.eq('person', user) : all;
}
