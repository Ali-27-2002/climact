import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { OwnTaskControls } from '@/components/plan-form';
import { Link } from '@/i18n/routing';
import { displayName } from '@/lib/organization-rules';
import { type Activity, loadPlan, type Task } from '@/lib/plan';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('plan'))('title') };
}

const link = 'inline-block py-2 text-river underline underline-offset-4';

export default async function PlanPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/plan'>) {
  const { locale, slug, project: id } = await params;
  const { project, can, user, activities, tasks, team, sites, overdue } = await loadPlan(locale, slug, id);
  const t = await getTranslations('plan');
  const format = await getFormatter();
  const here = `/o/${slug}/projects/${id}`;
  const edit = can('plan.write');

  // Calendar days, not moments: shown as entered, whatever the time zone.
  const day = (date: string | null) => date && format.dateTime(new Date(date), { dateStyle: 'long', timeZone: 'UTC' });
  const person = (who: string | null) =>
    who && (
      <>
        <bdi>{team.find((member) => member.id === who)?.name || t('noName')}</bdi>
        {who === user.id && ` (${t('you')})`}
      </>
    );
  const activityOf = (task: Task) => activities.find((activity) => activity.id === task.activity_id);
  const siteOf = (task: Task) => sites.find((site) => site.id === task.site_id);

  const facts = (rows: [string, ReactNode][]) => (
    <dl className="mt-2 grid gap-1">
      {rows
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label} className="wrap-anywhere">
            <dt className="inline text-muted">{label}: </dt>
            <dd className="inline">{value}</dd>
          </div>
        ))}
    </dl>
  );
  const editLink = (kind: 'activities' | 'tasks', item: string, name: string) =>
    edit && (
      <Link href={`${here}/plan/${kind}/${item}`} className={`mt-1 ${link}`}>
        {t('edit')}
        <span className="sr-only"> {name}</span>
      </Link>
    );

  const activityList = (items: Activity[]) => (
    <ul className="mt-5 grid gap-4">
      {items.map((activity) => (
        <li key={activity.id} className="rounded-lg border border-line bg-surface p-5">
          <p className="text-lg font-semibold wrap-anywhere">
            <bdi>{displayName(activity, locale)}</bdi>
          </p>
          {overdue.has(activity.id) && <p className="mt-1 font-semibold text-alarm">{t('overdue')}</p>}
          {facts([
            [t('fields.status'), t(`activityStatuses.${activity.status}`)],
            [t('fields.completion'), <bdi key="completion">{format.number(activity.completion / 100, { style: 'percent' })}</bdi>],
            [t('fields.start_date'), day(activity.start_date)],
            [t('fields.end_date'), day(activity.end_date)],
            [t('fields.responsible_id'), person(activity.responsible_id)],
          ])}
          {editLink('activities', activity.id, displayName(activity, locale))}
        </li>
      ))}
    </ul>
  );
  const taskList = (items: Task[]) => (
    <ul className="mt-5 grid gap-4">
      {items.map((task) => {
        const activity = activityOf(task);
        const site = siteOf(task);
        return (
          <li key={task.id} className="rounded-lg border border-line bg-surface p-5">
            <p className="text-lg font-semibold wrap-anywhere">
              <bdi>{task.title}</bdi>
            </p>
            {overdue.has(task.id) && <p className="mt-1 font-semibold text-alarm">{t('overdue')}</p>}
            {task.description && (
              <p dir="auto" className="mt-1 leading-relaxed wrap-anywhere whitespace-pre-line">
                {task.description}
              </p>
            )}
            {facts([
              [t('fields.status'), t(`taskStatuses.${task.status}`)],
              [t('fields.assignee_id'), person(task.assignee_id) ?? t('nobody')],
              [t('fields.due_date'), day(task.due_date)],
              [t('fields.priority'), task.priority !== 'normal' && t(`priorities.${task.priority}`)],
              [t('fields.activity_id'), activity && <bdi key="activity">{displayName(activity, locale)}</bdi>],
              [t('fields.site_id'), site && <bdi key="site">{`${site.code} · ${displayName(site, locale)}`}</bdi>],
            ])}
            {task.assignee_id === user.id && <OwnTaskControls task={task.id} title={task.title} status={task.status} />}
            {editLink('tasks', task.id, task.title)}
          </li>
        );
      })}
    </ul>
  );
  const folded = (label: string, list: ReactNode) => (
    <details className="mt-6">
      <summary className="cursor-pointer py-2 text-river">{label}</summary>
      {list}
    </details>
  );

  const current = activities.filter(({ status }) => status !== 'completed' && status !== 'cancelled');
  const ended = activities.filter((activity) => !current.includes(activity));
  const open = tasks.filter(({ status }) => status === 'open' || status === 'in_progress');
  const closed = tasks.filter((task) => !open.includes(task));
  const mine = open.filter(({ assignee_id }) => assignee_id === user.id);
  const others = open.filter((task) => !mine.includes(task));

  return (
    <div className="max-w-2xl py-10">
      <Link href={here} className={link}>
        <bdi>{displayName(project, locale)}</bdi>
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{t('title')}</h1>

      {mine.length > 0 && (
        <section className="mt-8">
          <h2 className="text-xl font-semibold">{t('own.title')}</h2>
          {taskList(mine)}
        </section>
      )}

      <section className="mt-10">
        <h2 className="text-xl font-semibold">{t(mine.length ? 'otherTasks' : 'tasks')}</h2>
        {edit && (
          <Link href={`${here}/plan/tasks/new`} className={link}>
            {t('newTask')}
          </Link>
        )}
        {others.length ? taskList(others) : <p className="mt-3 leading-relaxed text-muted">{t('noTasks')}</p>}
        {closed.length > 0 && folded(t('closedTasks', { count: closed.length }), taskList(closed))}
      </section>

      <section className="mt-10 border-t border-line pt-8">
        <h2 className="text-xl font-semibold">{t('activities')}</h2>
        {edit && (
          <Link href={`${here}/plan/activities/new`} className={link}>
            {t('newActivity')}
          </Link>
        )}
        {current.length ? activityList(current) : <p className="mt-3 leading-relaxed text-muted">{t('noActivities')}</p>}
        {ended.length > 0 && folded(t('closedActivities', { count: ended.length }), activityList(ended))}
      </section>
    </div>
  );
}
