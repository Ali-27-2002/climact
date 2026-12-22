import { z } from 'zod';
import { emptyAsNull } from './organization-rules';
import { latinDigits } from './project-rules';

export const planKinds = ['activities', 'tasks'] as const;
export type PlanKind = (typeof planKinds)[number];
export const activityStatuses = ['planned', 'in_progress', 'completed', 'cancelled'] as const;
export type ActivityStatus = (typeof activityStatuses)[number];
export const taskStatuses = ['open', 'in_progress', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof taskStatuses)[number];
export const priorities = ['low', 'normal', 'high'] as const;
export type Priority = (typeof priorities)[number];

export const planFields = {
  activities: ['name', 'name_ar', 'status', 'completion', 'start_date', 'end_date', 'responsible_id'],
  tasks: ['title', 'assignee_id', 'due_date', 'priority', 'status', 'activity_id', 'site_id', 'description'],
} as const;
export type PlanField = (typeof planFields)[PlanKind][number];
export type PlanFormState = {
  problem?: 'denied' | 'unavailable' | 'gone';
  fields?: PlanField[];
  values?: Partial<Record<PlanField, string>>;
};
export type TaskStatusState = { problem?: 'denied' | 'unavailable' };

const name = z.string().trim().min(2).max(300);
const date = emptyAsNull(z.iso.date());
const reference = emptyAsNull(z.uuid());
const percent = z
  .string()
  .transform((text) => latinDigits(text).replace(/\s*[%٪]$/, ''))
  .pipe(z.string().regex(/^(\d{1,2}|100)$/))
  .transform(Number);

// The limits repeat the database's own checks, to explain a problem before it gets there.
export const planSchemas = {
  activities: z
    .object({
      name,
      name_ar: emptyAsNull(name),
      status: z.enum(activityStatuses),
      completion: percent,
      start_date: date,
      end_date: date,
      responsible_id: reference,
    })
    .refine(({ start_date, end_date }) => !start_date || !end_date || end_date >= start_date, { path: ['end_date'] })
    // The form says so next to the field.
    .transform((activity) => ({ ...activity, completion: activity.status === 'completed' ? 100 : activity.completion })),
  tasks: z.object({
    title: name,
    assignee_id: reference,
    due_date: date,
    priority: z.enum(priorities),
    status: z.enum(taskStatuses),
    activity_id: reference,
    site_id: reference,
    description: emptyAsNull(z.string().trim().max(4000)),
  }),
};

/** What an assignee may set on their own task. The database refuses anything else. */
export const ownTaskChange = z.object({ task: z.uuid(), status: z.enum(['open', 'in_progress', 'done']) });
export const nextStatuses: Record<TaskStatus, ('open' | 'in_progress' | 'done')[]> = {
  open: ['in_progress', 'done'],
  in_progress: ['done'],
  done: ['open'],
  cancelled: [],
};
