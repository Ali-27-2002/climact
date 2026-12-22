-- CLIMACT schema design · 02 Projects: projects, teams, sites, work plan, tasks, background jobs
-- Status: DESIGN DRAFT (Module 2). Depends on 01.
--
-- Tenant-safety pattern used from here on:
--   * every tenant row carries organization_id AND project_id
--   * (organization_id, project_id) references projects(organization_id, id)
--   * children reference parents through (project_id, parent_id)
-- so a row that points across tenants or projects cannot be stored, even by code that bypasses RLS.

create table public.projects (
  id                         uuid primary key default gen_random_uuid(),
  organization_id            uuid not null references public.organizations (id) on delete cascade,
  code                       text not null check (length(trim(code)) between 1 and 40),
  name                       text not null check (length(trim(name)) between 2 and 300),
  name_ar                    text,
  description                text,
  status                     text not null default 'draft'
                             check (status in ('draft', 'pending_approval', 'active', 'on_hold', 'completed', 'cancelled', 'archived')),
  start_date                 date,
  end_date                   date,
  funder                     text,
  budget_amount              numeric(16, 2) check (budget_amount >= 0),
  budget_currency            char(3) check (budget_currency ~ '^[A-Z]{3}$'),
  require_independent_review boolean not null default true,  -- nobody approves data they entered
  created_by                 uuid references auth.users (id) on delete set null,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  check (end_date >= start_date),
  check ((budget_amount is null) = (budget_currency is null))
);

create table public.project_members (
  organization_id uuid not null,
  project_id      uuid not null,
  user_id         uuid not null,
  role            public.project_role not null,
  created_at      timestamptz not null default now(),
  primary key (project_id, user_id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  -- leaving the organization removes every project role with it
  foreign key (organization_id, user_id) references public.organization_members (organization_id, user_id) on delete cascade
);
create index on public.project_members (user_id);
create index on public.project_members (organization_id, user_id);

create function private.project_ids_with(p_permission text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.projects p
  where p.organization_id in (select private.org_ids_with(p_permission))
  union
  select pm.project_id
  from public.project_members pm
  join private.project_role_permissions rp on rp.role = pm.role and rp.permission = p_permission
  where pm.user_id = (select auth.uid())
    and pm.organization_id in (select private.org_ids_with('org.access'))
$$;

-- Guests cannot browse the member directory, but everyone sees the names of their project teammates.
create or replace function private.visible_user_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select user_id from public.organization_members
  where organization_id in (select private.org_ids_with('member.read'))
  union
  select user_id from public.project_members
  where project_id in (select private.project_ids_with('project.read'))
$$;

create table public.sites (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null,
  project_id           uuid not null,
  code                 text not null,
  name                 text not null,
  name_ar              text,
  geom                 extensions.geometry(Geometry, 4326) not null,
  location_sensitivity text not null default 'normal' check (location_sensitivity in ('normal', 'restricted')),
  archived_at          timestamptz,
  created_by           uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (project_id, id),
  unique (project_id, code),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  check (extensions.st_geometrytype(geom) in ('ST_Point', 'ST_Polygon', 'ST_MultiPolygon')),
  check (extensions.st_isvalid(geom))
);
create index on public.sites using gist (geom);
create index on public.sites (organization_id);

create table public.activities (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  name            text not null,
  name_ar         text,
  start_date      date,
  end_date        date,
  status          text not null default 'planned' check (status in ('planned', 'in_progress', 'completed', 'cancelled')),
  responsible_id  uuid,
  completion      smallint not null default 0 check (completion between 0 and 100),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, responsible_id) references public.project_members (project_id, user_id) on delete set null (responsible_id),
  check (end_date >= start_date)
);
create index on public.activities (organization_id);

create table public.tasks (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  activity_id     uuid,
  site_id         uuid,
  title           text not null,
  description     text,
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
  -- tasks go only to people on the project; removing them unassigns the task
  foreign key (project_id, assignee_id) references public.project_members (project_id, user_id) on delete set null (assignee_id)
);
create index on public.tasks (project_id, status);
create index on public.tasks (assignee_id) where status in ('open', 'in_progress');
create index on public.tasks (organization_id);

create table public.documents (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  name            text not null,
  storage_path    text not null unique,
  mime_type       text not null,
  size_bytes      bigint not null check (size_bytes between 1 and 52428800),
  sha256          text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by     uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (project_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade
);
create index on public.documents (organization_id);

-- Durable background work, claimed with FOR UPDATE SKIP LOCKED. Not reachable through the API.
create table private.jobs (
  id           bigint generated always as identity primary key,
  kind         text not null,
  payload      jsonb not null default '{}',
  dedupe_key   text,
  status       text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'dead')),
  attempts     int not null default 0,
  max_attempts int not null default 5,
  run_after    timestamptz not null default now(),
  locked_until timestamptz,
  last_error   text,
  created_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create unique index on private.jobs (kind, dedupe_key) where status in ('queued', 'running');
create index on private.jobs (run_after) where status = 'queued';
alter table private.jobs enable row level security;

-- Background worker identity: least privilege instead of the all-powerful service key.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'climact_worker') then
    create role climact_worker nologin;
  end if;
end $$;
grant usage on schema private to climact_worker;

-- An expired lease is claimable again, so a crashed worker never strands a job. A job that crashed on
-- its last attempt is marked dead. Delivery is at-least-once: every handler must be idempotent.
create function private.claim_job(p_kinds text[], p_lease interval default '10 minutes') returns setof private.jobs
language sql volatile security definer set search_path = '' as $$
  with expired as (
    update private.jobs set status = 'dead', finished_at = now(), last_error = coalesce(last_error, 'worker lost')
    where status = 'running' and locked_until < now() and attempts >= max_attempts)
  update private.jobs j
  set status = 'running', attempts = j.attempts + 1, locked_until = now() + p_lease
  where j.id = (
    select id from private.jobs
    where kind = any (p_kinds) and attempts < max_attempts
      and ((status = 'queued' and run_after <= now()) or (status = 'running' and locked_until < now()))
    order by run_after, id limit 1 for update skip locked)
  returning j.*
$$;

create function private.finish_job(p_id bigint, p_error text default null) returns void
language sql volatile security definer set search_path = '' as $$
  update private.jobs set
    status       = case when p_error is null then 'succeeded' when attempts >= max_attempts then 'dead' else 'queued' end,
    run_after    = case when p_error is null then run_after else now() + (interval '30 seconds' * power(4, attempts)) end,
    finished_at  = case when p_error is null or attempts >= max_attempts then now() end,
    locked_until = null,
    last_error   = p_error
  where id = p_id and status = 'running'
$$;
grant execute on function private.claim_job(text[], interval), private.finish_job(bigint, text) to climact_worker;

-- ---------------------------------------------------------------- triggers

create trigger touch before update on public.projects   for each row execute function private.touch_updated_at();
create trigger touch before update on public.sites      for each row execute function private.touch_updated_at();
create trigger touch before update on public.activities for each row execute function private.touch_updated_at();
create trigger touch before update on public.tasks      for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.projects
  for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.project_members
  for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.sites
  for each row execute function private.audit_row('geom');

-- ---------------------------------------------------------------- row level security

alter table public.projects        enable row level security;
alter table public.project_members enable row level security;
alter table public.sites           enable row level security;
alter table public.activities      enable row level security;
alter table public.tasks           enable row level security;

-- The organization branch is spelled out so INSERT ... RETURNING works: project_ids_with() reads the
-- table with the statement's snapshot and cannot see a row that same statement is inserting.
create policy select_project on public.projects for select to authenticated
  using (organization_id in (select private.org_ids_with('project.read'))
         or id in (select private.project_ids_with('project.read')));
create policy insert_project on public.projects for insert to authenticated
  with check (organization_id in (select private.org_ids_with('project.create')) and created_by = (select auth.uid()));
create policy update_project on public.projects for update to authenticated
  using (id in (select private.project_ids_with('project.update')))
  with check (id in (select private.project_ids_with('project.update')));

create policy select_team on public.project_members for select to authenticated
  using (project_id in (select private.project_ids_with('project.read')));
create policy insert_team on public.project_members for insert to authenticated
  with check (project_id in (select private.project_ids_with('project.member.manage')));
create policy update_team on public.project_members for update to authenticated
  using (project_id in (select private.project_ids_with('project.member.manage')))
  with check (project_id in (select private.project_ids_with('project.member.manage')));
create policy delete_team on public.project_members for delete to authenticated
  using (project_id in (select private.project_ids_with('project.member.manage')));

-- Restricted locations are hidden from viewers (donors, partners).
create policy select_site on public.sites for select to authenticated
  using (project_id in (select private.project_ids_with('project.read'))
         and (location_sensitivity = 'normal'
              or project_id in (select private.project_ids_with('submission.create'))));
create policy insert_site on public.sites for insert to authenticated
  with check (project_id in (select private.project_ids_with('site.write')));
create policy update_site on public.sites for update to authenticated
  using (project_id in (select private.project_ids_with('site.write')))
  with check (project_id in (select private.project_ids_with('site.write')));

create policy select_activity on public.activities for select to authenticated
  using (project_id in (select private.project_ids_with('project.read')));
create policy write_activity on public.activities for all to authenticated
  using (project_id in (select private.project_ids_with('plan.write')))
  with check (project_id in (select private.project_ids_with('plan.write')));

create policy select_task on public.tasks for select to authenticated
  using (project_id in (select private.project_ids_with('project.read')));
create policy write_task on public.tasks for all to authenticated
  using (project_id in (select private.project_ids_with('plan.write')))
  with check (project_id in (select private.project_ids_with('plan.write')));

alter table public.documents enable row level security;
create policy select_document on public.documents for select to authenticated
  using (project_id in (select private.project_ids_with('measurement.write')));
create policy insert_document on public.documents for insert to authenticated
  with check (project_id in (select private.project_ids_with('measurement.write')) and uploaded_by = (select auth.uid()));

-- Assignees change only the status of their own task, through this function.
create function private.set_task_status(p_task uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.tasks set status = p_status
  where id = p_task and assignee_id = auth.uid()
    and project_id in (select private.project_ids_with('project.read'));
  if not found then raise exception 'task not found' using errcode = 'P0002'; end if;
end $$;
create function public.set_task_status(p_task uuid, p_status text) returns void
language sql security invoker set search_path = '' as $$ select private.set_task_status(p_task, p_status) $$;

-- ---------------------------------------------------------------- grants
-- organization_id / project_id / id are never updatable: a row cannot move between tenants.

grant select, insert on public.projects, public.sites, public.documents to authenticated;
grant update (code, name, name_ar, description, status, start_date, end_date, funder, budget_amount, budget_currency,
              require_independent_review) on public.projects to authenticated;
grant update (code, name, name_ar, geom, location_sensitivity, archived_at) on public.sites to authenticated;
grant select, insert, delete on public.project_members, public.activities, public.tasks to authenticated;
grant update (role) on public.project_members to authenticated;
grant update (name, name_ar, start_date, end_date, status, responsible_id, completion) on public.activities to authenticated;
grant update (activity_id, site_id, title, description, assignee_id, due_date, priority, status) on public.tasks to authenticated;
grant execute on function private.project_ids_with(text),
  private.set_task_status(uuid, text), public.set_task_status(uuid, text) to authenticated;
