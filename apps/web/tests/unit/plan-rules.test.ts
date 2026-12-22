import { expect, it, test } from 'vitest';
import { nextStatuses, ownTaskChange, planSchemas } from '../../src/lib/plan-rules';

const activity = { name: 'Planting', name_ar: '', status: 'planned', completion: '0', start_date: '', end_date: '', responsible_id: '' };
const task = { title: 'Visit', assignee_id: '', due_date: '', priority: 'normal', status: 'open', activity_id: '', site_id: '', description: '' };
const wrong = (kind: 'activities' | 'tasks', change: object) =>
  planSchemas[kind].safeParse({ ...(kind === 'tasks' ? task : activity), ...change }).error?.issues.map(({ path }) => path[0]);

it('stores empty fields as nothing', () => {
  expect(planSchemas.activities.parse(activity)).toEqual({
    name: 'Planting', name_ar: null, status: 'planned', completion: 0, start_date: null, end_date: null, responsible_id: null,
  });
  expect(planSchemas.tasks.parse(task)).toMatchObject({ assignee_id: null, due_date: null, activity_id: null, site_id: null, description: null });
});

test.each([['٤٠', 40], ['40%', 40], ['٤٠٪', 40], [' 100 ', 100]])('reads the completion %s', (completion, value) =>
  expect(planSchemas.activities.parse({ ...activity, completion }).completion).toBe(value),
);

test.each(['', '101', '-1', '4.5', 'half'])('refuses the completion "%s"', (completion) =>
  expect(wrong('activities', { completion })).toEqual(['completion']),
);

it('a completed activity is at 100', () =>
  expect(planSchemas.activities.parse({ ...activity, status: 'completed', completion: '40' }).completion).toBe(100));

it('names the field that is wrong', () => {
  expect(wrong('activities', { start_date: '2026-05-02', end_date: '2026-05-01' })).toEqual(['end_date']);
  expect(wrong('activities', { start_date: '2026-05-01', end_date: '2026-05-01' })).toBeUndefined();
  expect(wrong('tasks', { title: ' ', due_date: '2026-02-30', assignee_id: 'x' })).toEqual(['title', 'assignee_id', 'due_date']);
});

it('assignees are offered only what the database allows them', () => {
  const task = crypto.randomUUID();
  for (const status of Object.values(nextStatuses).flat()) expect(ownTaskChange.safeParse({ task, status }).success).toBe(true);
  expect(ownTaskChange.safeParse({ task, status: 'cancelled' }).success).toBe(false);
  expect(nextStatuses.cancelled).toEqual([]);
});
