import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { AddToTeamForm, TeamControls } from '@/components/team-forms';
import { Link } from '@/i18n/routing';
import { displayName } from '@/lib/organization-rules';
import { type ProjectRole, projectRoles } from '@/lib/project-rules';
import { loadProject } from '@/lib/projects';
import { requireUser } from '@/lib/supabase';

type Props = PageProps<'/[locale]/o/[slug]/projects/[project]'>;

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('projects'))('one') };
}

export default async function ProjectPage({ params }: Props) {
  const { locale, slug, project: id } = await params;
  const { organization, project, can, canInOrganization } = await loadProject(locale, slug, id);
  const { supabase, user } = await requireUser(locale);
  const manage = can('project.member.manage');

  const [team, profiles, members, emails] = await Promise.all([
    supabase
      .from('project_members')
      .select('user_id,role')
      .eq('project_id', project.id)
      .order('created_at')
      .returns<{ user_id: string; role: ProjectRole }[]>(),
    // Also people of the reader's other organizations; only those of this project are looked up below.
    supabase.from('profiles').select('id,full_name'),
    supabase
      .from('organization_members')
      .select('user_id')
      .eq('organization_id', organization.id)
      .eq('status', 'active')
      .order('joined_at')
      .returns<{ user_id: string }[]>(),
    supabase.rpc('org_member_emails', { p_org: organization.id }),
  ]);
  const error = team.error ?? profiles.error ?? members.error ?? emails.error;
  if (error) throw new Error(`project team could not be read: ${error.code}`);

  const t = await getTranslations('projects');
  const s = await getTranslations('sites');
  const climate = await getTranslations('climate');
  const plan = await getTranslations('plan');
  const documents = await getTranslations('documents');
  const forms = await getTranslations('forms');
  const format = await getFormatter();
  const names = new Map(profiles.data!.map((p) => [p.id as string, p.full_name as string]));
  const addresses = new Map((emails.data as { user_id: string; email: string }[]).map((e) => [e.user_id, e.email]));
  const nameOf = (person: string) => names.get(person) || t('team.noName');
  // Names are chosen freely, so whoever may see the address sees both.
  const labelOf = (person: string) => [nameOf(person), addresses.get(person)].filter(Boolean).join(' · ');
  const onTeam = new Set(team.data!.map(({ user_id }) => user_id));
  const others = members.data!.filter(({ user_id }) => !onTeam.has(user_id));

  // Calendar days, not moments: shown as entered, whatever the time zone.
  const day = (date: string) => format.dateTime(new Date(date), { dateStyle: 'long', timeZone: 'UTC' });
  const facts: [string, ReactNode][] = [
    [t('fields.code'), <bdi key="code">{project.code}</bdi>],
    [t('fields.status'), t(`statuses.${project.status}`)],
    [t('fields.start_date'), project.start_date && day(project.start_date)],
    [t('fields.end_date'), project.end_date && day(project.end_date)],
    [t('fields.funder'), project.funder && <bdi key="funder">{project.funder}</bdi>],
    [
      t('fields.budget_amount'),
      project.budget_amount !== null && (
        <bdi key="budget">{format.number(project.budget_amount, { style: 'currency', currency: project.budget_currency! })}</bdi>
      ),
    ],
  ];

  return (
    <div className="max-w-2xl py-10">
      <Link href={`/o/${slug}/projects`} className="inline-block py-2 text-river underline underline-offset-4">
        {t('back')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold wrap-anywhere">
        <bdi>{displayName(project, locale)}</bdi>
      </h1>
      <dl className="mt-6 grid gap-5 rounded-lg border border-line bg-surface p-5 sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="mt-1 font-semibold wrap-anywhere">
              {value || <span className="font-normal text-muted">{t('notSet')}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {project.description && (
        <p dir="auto" className="mt-6 leading-relaxed wrap-anywhere whitespace-pre-line">
          {project.description}
        </p>
      )}
      {can('project.update') && (
        <Link
          href={`/o/${slug}/projects/${project.id}/edit`}
          className="mt-6 inline-block py-2 text-river underline underline-offset-4"
        >
          {t('edit.title')}
        </Link>
      )}

      <section className="mt-12 border-t border-line pt-8">
        <h2 className="text-xl font-semibold">{plan('title')}</h2>
        <p className="mt-3 leading-relaxed text-muted">{plan('text')}</p>
        <Link href={`/o/${slug}/projects/${project.id}/plan`} className="mt-3 inline-block py-2 text-river underline underline-offset-4">
          {plan('show')}
        </Link>
      </section>

      <section className="mt-12 border-t border-line pt-8">
        <h2 className="text-xl font-semibold">{s('title')}</h2>
        <p className="mt-3 leading-relaxed text-muted">{s('text')}</p>
        <Link href={`/o/${slug}/projects/${project.id}/sites`} className="mt-3 inline-block py-2 text-river underline underline-offset-4">
          {s('open')}
        </Link>
      </section>

      <section className="mt-12 border-t border-line pt-8">
        <h2 className="text-xl font-semibold">{climate('title')}</h2>
        <p className="mt-3 leading-relaxed text-muted">{climate('text')}</p>
        <Link href={`/o/${slug}/projects/${project.id}/climate`} className="mt-3 inline-block py-2 text-river underline underline-offset-4">
          {climate('show')}
        </Link>
      </section>

      {(can('form.write') || can('submission.create')) && (
        <section className="mt-12 border-t border-line pt-8">
          <h2 className="text-xl font-semibold">{forms('title')}</h2>
          <p className="mt-3 leading-relaxed text-muted">{forms('text')}</p>
          <Link href={`/o/${slug}/projects/${project.id}/forms`} className="mt-3 inline-block py-2 text-river underline underline-offset-4">
            {forms('show')}
          </Link>
        </section>
      )}

      <section className="mt-12 border-t border-line pt-8">
        <h2 className="text-xl font-semibold">{documents('title')}</h2>
        <p className="mt-3 leading-relaxed text-muted">{documents('text')}</p>
        <Link href={`/o/${slug}/projects/${project.id}/documents`} className="mt-3 inline-block py-2 text-river underline underline-offset-4">
          {documents('show')}
        </Link>
      </section>

      <section className="mt-12 border-t border-line pt-8">
        <h2 className="text-xl font-semibold">{t('team.title')}</h2>
        <p className="mt-3 leading-relaxed text-muted">{t('team.text')}</p>
        {onTeam.size === 0 && <p className="mt-5">{t('team.none')}</p>}
        <ul className="mt-5 grid gap-4">
          {team.data!.map(({ user_id, role }) => (
            <li key={user_id} className="rounded-lg border border-line bg-surface p-5">
              <p className="font-semibold">
                <bdi>{nameOf(user_id)}</bdi>{' '}
                {user_id === user.id && <span className="font-normal text-muted">({t('team.you')})</span>}
              </p>
              {addresses.has(user_id) && (
                <p className="break-all text-muted">
                  <bdi>{addresses.get(user_id)}</bdi>
                </p>
              )}
              <p className="mt-1">{t(`roles.${role}`)}</p>
              {manage && <TeamControls slug={slug} project={project.id} person={user_id} name={nameOf(user_id)} role={role} />}
            </li>
          ))}
        </ul>
        <details className="mt-6">
          <summary className="cursor-pointer py-2 text-river">{t('team.rolesTitle')}</summary>
          <dl className="mt-2 grid gap-3 leading-relaxed">
            {projectRoles.map((role) => (
              <div key={role}>
                <dt className="font-semibold">{t(`roles.${role}`)}</dt>
                <dd className="text-muted">{t(`rolesText.${role}`)}</dd>
              </div>
            ))}
          </dl>
        </details>
        {manage && canInOrganization('member.read') && (
          <section className="mt-8">
            <h3 className="font-semibold">{t('team.addTitle')}</h3>
            {others.length ? (
              <AddToTeamForm
                slug={slug}
                project={project.id}
                people={others.map(({ user_id }) => ({ id: user_id, name: labelOf(user_id) }))}
              />
            ) : (
              <p className="mt-3 leading-relaxed text-muted">{t('team.nobodyLeft')}</p>
            )}
          </section>
        )}
      </section>
    </div>
  );
}
