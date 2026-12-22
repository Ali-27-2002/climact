-- Module 2 · Work that is not finished yet, across projects. Numbers and lists read this one view, so they always agree.

-- An unknown zone would break every reading of the view, so it cannot be saved.
alter table public.organizations add constraint organizations_timezone_known
  check (timezone ~ '^[A-Z][A-Za-z_]+(/[A-Z][A-Za-z_]+)+$'
         and (timestamptz '2026-01-01 00:00:00+00' at time zone timezone) is not null);

-- security_invoker: the access rules of the tables below apply to whoever reads it.
create view public.open_work with (security_invoker = true) as
select w.*, coalesce(w.due < (now() at time zone o.timezone)::date, false) as overdue
from (
  select 'tasks' as kind, id, organization_id, project_id, title as name, null as name_ar, status, due_date as due, assignee_id as person
  from public.tasks where status in ('open', 'in_progress')
  union all
  select 'activities', id, organization_id, project_id, name, name_ar, status, end_date, responsible_id
  from public.activities where status in ('planned', 'in_progress')
) w
join public.projects p on p.id = w.project_id and p.status not in ('completed', 'cancelled', 'archived')
join public.organizations o on o.id = w.organization_id;

grant select on public.open_work to authenticated;
