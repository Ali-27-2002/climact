-- CLIMACT schema design · 02 Projects: documents, background jobs
-- Status: DESIGN DRAFT (rest of Module 2). Projects, teams, sites, activities and tasks are already migrations.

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

-- ---------------------------------------------------------------- row level security

alter table public.documents enable row level security;
create policy select_document on public.documents for select to authenticated
  using (project_id in (select private.project_ids_with('measurement.write')));
create policy insert_document on public.documents for insert to authenticated
  with check (project_id in (select private.project_ids_with('measurement.write')) and uploaded_by = (select auth.uid()));

-- ---------------------------------------------------------------- grants
-- organization_id / project_id / id are never updatable: a row cannot move between tenants.

grant select, insert on public.documents to authenticated;
