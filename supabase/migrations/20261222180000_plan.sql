-- Module 2 · The work plan of a project: activities, and the tasks of the people on it.

create table public.activities (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  name            text not null check (length(trim(name)) between 2 and 300),
  name_ar         text check (length(trim(name_ar)) between 2 and 300),
  start_date      date,
  end_date        date,
  status          text not null default 'planned' check (status in ('planned', 'in_progress', 'completed', 'cancelled')),
  responsible_id  uuid,
  completion      smallint not null default 0 check (completion between 0 and 100),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, responsible_id) references public.project_members (project_id, user_id) on delete set null (responsible_id),
  check (end_date >= start_date),
  check (status <> 'completed' or completion = 100)
);
create index on public.activities (organization_id);
create index on public.activities (project_id, responsible_id);

create table public.tasks (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  activity_id     uuid,
  site_id         uuid,
  title           text not null check (length(trim(title)) between 2 and 300),
  description     text check (length(description) <= 4000),
  assignee_id     uuid,
  due_date        date,
  priority        text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  status          text not null default 'open' check (status in ('open', 'in_progress', 'done', 'cancelled')),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, activity_id) references public.activities (project_id, id) on delete set null (activity_id),
  foreign key (project_id, site_id)     references public.sites (project_id, id)      on delete set null (site_id),
  -- Tasks go only to people on the project; removing them leaves the task without an assignee.
  foreign key (project_id, assignee_id) references public.project_members (project_id, user_id) on delete set null (assignee_id)
);
create index on public.tasks (project_id, status);
create index on public.tasks (project_id, assignee_id);
create index on public.tasks (assignee_id) where status in ('open', 'in_progress');
create index on public.tasks (organization_id);

-- ---------------------------------------------------------------- triggers

create trigger touch before update on public.activities for each row execute function private.touch_updated_at();
create trigger touch before update on public.tasks      for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.activities for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.tasks      for each row execute function private.audit_row();

-- ---------------------------------------------------------------- row level security

alter table public.activities enable row level security;
alter table public.tasks      enable row level security;

create policy select_activity on public.activities for select to authenticated
  using (project_id in (select private.project_ids_with('project.read')));
create policy insert_activity on public.activities for insert to authenticated
  with check (project_id in (select private.project_ids_with('plan.write')) and created_by = (select auth.uid()));
create policy update_activity on public.activities for update to authenticated
  using (project_id in (select private.project_ids_with('plan.write')))
  with check (project_id in (select private.project_ids_with('plan.write')));

create policy select_task on public.tasks for select to authenticated
  using (project_id in (select private.project_ids_with('project.read')));
create policy insert_task on public.tasks for insert to authenticated
  with check (project_id in (select private.project_ids_with('plan.write')) and created_by = (select auth.uid()));
create policy update_task on public.tasks for update to authenticated
  using (project_id in (select private.project_ids_with('plan.write')))
  with check (project_id in (select private.project_ids_with('plan.write')));

-- Assignees change only the status of their own task, through this function. Cancelling is the manager's decision.
create function private.set_task_status(p_task uuid, p_status text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('open', 'in_progress', 'done') then
    raise exception 'status not allowed' using errcode = '22023';
  end if;
  update public.tasks set status = p_status
  where id = p_task and assignee_id = (select auth.uid()) and status <> 'cancelled'
    and project_id in (select private.project_ids_with('project.read'));
  if not found then raise exception 'task not found' using errcode = 'P0002'; end if;
  return p_status;
end $$;
create function public.set_task_status(p_task uuid, p_status text) returns text
language sql security invoker set search_path = '' as $$ select private.set_task_status(p_task, p_status) $$;

-- ---------------------------------------------------------------- grants
-- organization_id / project_id / id are never updatable. Activities and tasks are cancelled, not deleted.

grant select on public.activities, public.tasks to authenticated;
grant insert (organization_id, project_id, name, name_ar, start_date, end_date, status, responsible_id, completion, created_by)
  on public.activities to authenticated;
grant update (name, name_ar, start_date, end_date, status, responsible_id, completion) on public.activities to authenticated;
grant insert (organization_id, project_id, activity_id, site_id, title, description, assignee_id, due_date, priority, status, created_by)
  on public.tasks to authenticated;
grant update (activity_id, site_id, title, description, assignee_id, due_date, priority, status) on public.tasks to authenticated;
grant execute on function private.set_task_status(uuid, text), public.set_task_status(uuid, text) to authenticated;
