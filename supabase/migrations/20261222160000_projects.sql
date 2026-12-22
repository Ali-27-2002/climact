-- Module 2 · Projects and the people on them. Sites, activities, tasks and documents follow in their own migrations.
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
  name_ar                    text check (length(trim(name_ar)) between 2 and 300),
  description                text check (length(description) <= 4000),
  status                     text not null default 'draft'
                             check (status in ('draft', 'pending_approval', 'active', 'on_hold', 'completed', 'cancelled', 'archived')),
  start_date                 date,
  end_date                   date,
  funder                     text check (length(funder) <= 300),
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

-- ---------------------------------------------------------------- permissions

-- Both branches go through org_ids_with, so suspension and two-step sign-in apply here too.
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

-- What the signed-in person may do in one project. Display only, like my_org_permissions.
create function private.my_project_permissions(p_project uuid) returns setof text
language sql stable security definer set search_path = '' as $$
  select p.permission
  from (select distinct permission from private.project_role_permissions) p
  where p_project in (select private.project_ids_with(p.permission))
$$;
create function public.my_project_permissions(p_project uuid) returns setof text
language sql stable security invoker set search_path = '' as $$ select private.my_project_permissions(p_project) $$;

-- Guests cannot browse the member directory, but everyone sees the names of their project teammates.
create or replace function private.visible_user_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select user_id from public.organization_members
  where organization_id in (select private.org_ids_with('member.read'))
  union
  select user_id from public.project_members
  where project_id in (select private.project_ids_with('project.read'))
$$;

-- ---------------------------------------------------------------- triggers

create trigger touch before update on public.projects for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.projects
  for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.project_members
  for each row execute function private.audit_row();

-- ---------------------------------------------------------------- row level security

alter table public.projects        enable row level security;
alter table public.project_members enable row level security;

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

-- ---------------------------------------------------------------- grants
-- organization_id / project_id / id are never updatable: a row cannot move between tenants.
-- require_independent_review is not writable yet: Module 3 decides who may relax it.
-- Projects are archived, not deleted.

grant select on public.projects, public.project_members to authenticated;
grant insert (organization_id, code, name, name_ar, description, status, start_date, end_date, funder, budget_amount,
              budget_currency, created_by) on public.projects to authenticated;
grant update (code, name, name_ar, description, status, start_date, end_date, funder, budget_amount, budget_currency)
  on public.projects to authenticated;
grant insert (organization_id, project_id, user_id, role), update (role), delete on public.project_members to authenticated;

grant execute on function private.project_ids_with(text),
  private.my_project_permissions(uuid), public.my_project_permissions(uuid) to authenticated;
