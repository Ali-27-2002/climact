-- CLIMACT schema design · 06 Reports and AI assistant
-- Status: DESIGN DRAFT (Modules 6 and 8). Depends on 01-05.

create table public.reports (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  title           text not null,
  template_code   text not null,          -- templates are versioned in the code base
  locale          text not null check (locale in ('ar', 'en')),
  period_start    date not null,
  period_end      date not null,
  status          text not null default 'draft' check (status in ('draft', 'approved')),
  approved_version int,
  approved_by     uuid references auth.users (id) on delete set null,
  approved_at     timestamptz,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  check (period_end >= period_start),
  check ((status = 'approved') = (approved_version is not null and approved_at is not null))
);
create index on public.reports (organization_id);

-- Each save is a new immutable version holding the text AND the figures it quotes. Text refers to
-- figures by key ({{fig:rainfall_q1}}); the renderer fills them from data_snapshot. The language
-- model writes sentences, never numbers.
create table public.report_versions (
  report_id       uuid not null,
  version         int not null check (version > 0),
  organization_id uuid not null,
  project_id      uuid not null,
  content         jsonb not null,
  data_snapshot   jsonb not null,
  ai_assisted     boolean not null,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  primary key (report_id, version),
  foreign key (project_id, report_id) references public.reports (project_id, id) on delete cascade
);
create index on public.report_versions (organization_id);
create index on public.report_versions (project_id, report_id);
alter table public.reports add foreign key (id, approved_version) references public.report_versions (report_id, version);

create table public.report_exports (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  report_id       uuid not null,
  version         int not null,
  format          text not null check (format in ('pdf', 'docx')),
  status          text not null default 'queued' check (status in ('queued', 'ready', 'failed')),
  storage_path    text unique,
  sha256          text,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (report_id, version) references public.report_versions (report_id, version) on delete cascade,
  check ((status = 'ready') = (storage_path is not null and sha256 is not null))
);
create index on public.report_exports (report_id, version);
create index on public.report_exports (organization_id);

create table public.ai_conversations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  user_id         uuid not null references auth.users (id) on delete cascade,
  title           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade
);
create index on public.ai_conversations (user_id, updated_at desc);
create index on public.ai_conversations (organization_id);
create index on public.ai_conversations (project_id);

create table public.ai_messages (
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  position        int not null,
  role            text not null check (role in ('user', 'assistant')),
  content         jsonb not null,  -- API content blocks stored unmodified; the API requires exact replay
  model           text,
  stop_reason     text,
  created_at      timestamptz not null default now(),
  primary key (conversation_id, position)
);

-- One row per model call. Kept when a conversation is deleted, because it drives budgets and billing.
create table public.ai_usage (
  id                 bigint generated always as identity primary key,
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  user_id            uuid references auth.users (id) on delete set null,
  feature            text not null check (feature in ('assistant', 'report_draft', 'translation')),
  model              text not null,
  input_tokens       int not null,
  output_tokens      int not null,
  cache_read_tokens  int not null default 0,
  cache_write_tokens int not null default 0,
  cost_usd           numeric(12, 6) not null,
  created_at         timestamptz not null default now()
);
create index on public.ai_usage (organization_id, created_at);

create table public.ai_budgets (
  organization_id   uuid primary key references public.organizations (id) on delete cascade,
  monthly_limit_usd numeric(10, 2) not null check (monthly_limit_usd >= 0)
);

-- ---------------------------------------------------------------- rules

create trigger immutable before update on public.report_versions
  for each row execute function private.reject_change('created_by');
create trigger touch before update on public.reports          for each row execute function private.touch_updated_at();
create trigger touch before update on public.ai_conversations for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.reports
  for each row execute function private.audit_row();

create function private.approve_report(p_id uuid, p_version int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.reports
  set status = 'approved', approved_version = p_version, approved_by = auth.uid(), approved_at = now()
  where id = p_id and status = 'draft'
    and project_id in (select private.project_ids_with('report.approve'))
    and p_version = (select max(version) from public.report_versions where report_id = p_id);
  if not found then raise exception 'report not found, or a newer version exists' using errcode = '40001'; end if;
end $$;
create function public.approve_report(p_id uuid, p_version int) returns void
language sql security invoker set search_path = '' as $$ select private.approve_report(p_id, p_version) $$;

-- AI needs both: the person's permission and the organization's opt-in.
create function private.ai_project_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.projects p join public.organizations o on o.id = p.organization_id
  where o.ai_enabled and p.id in (select private.project_ids_with('ai.use'))
$$;

-- ---------------------------------------------------------------- row level security

alter table public.reports          enable row level security;
alter table public.report_versions  enable row level security;
alter table public.report_exports   enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.ai_messages      enable row level security;
alter table public.ai_usage         enable row level security;
alter table public.ai_budgets       enable row level security;

create policy select_report on public.reports for select to authenticated
  using ((status = 'approved' and project_id in (select private.project_ids_with('project.read')))
         or project_id in (select private.project_ids_with('report.write')));
create policy insert_report on public.reports for insert to authenticated
  with check (project_id in (select private.project_ids_with('report.write')) and created_by = (select auth.uid()) and status = 'draft');
create policy update_report on public.reports for update to authenticated
  using (project_id in (select private.project_ids_with('report.write')) and status = 'draft')
  with check (project_id in (select private.project_ids_with('report.write')));

create policy select_version on public.report_versions for select to authenticated
  using (project_id in (select private.project_ids_with('report.write'))
         or (report_id, version) in (select id, approved_version from public.reports where status = 'approved'));
create policy insert_version on public.report_versions for insert to authenticated
  with check (project_id in (select private.project_ids_with('report.write'))
              and created_by = (select auth.uid())
              and report_id in (select id from public.reports where status = 'draft'));

create policy select_export on public.report_exports for select to authenticated
  using ((report_id, version) in (select report_id, version from public.report_versions));
create policy insert_export on public.report_exports for insert to authenticated
  with check (project_id in (select private.project_ids_with('project.read'))
              and (report_id, version) in (select v.report_id, v.version from public.report_versions v
                                           where v.project_id = report_exports.project_id)
              and created_by = (select auth.uid()) and status = 'queued');

-- Conversations are private to the person who had them, including from their own administrators.
create policy own_conversation on public.ai_conversations for all to authenticated
  using (user_id = (select auth.uid()) and project_id in (select private.ai_project_ids()))
  with check (user_id = (select auth.uid()) and project_id in (select private.ai_project_ids()));
create policy own_messages on public.ai_messages for select to authenticated
  using (conversation_id in (select id from public.ai_conversations));
create policy admin_usage on public.ai_usage for select to authenticated
  using (organization_id in (select private.org_ids_with('usage.read')));
create policy admin_budget on public.ai_budgets for select to authenticated
  using (organization_id in (select private.org_ids_with('usage.read')));

create policy worker on public.report_versions for select to climact_worker using (true);
create policy worker on public.report_exports  for select to climact_worker using (true);
create policy worker_update on public.report_exports for update to climact_worker using (true) with check (true);

grant select, insert on public.reports, public.report_versions, public.report_exports to authenticated;
grant update (title, period_start, period_end) on public.reports to authenticated;
grant select, insert, delete on public.ai_conversations to authenticated;
grant update (title) on public.ai_conversations to authenticated;
-- Messages, usage and budgets are written only by the server, never by a browser.
grant select on public.ai_messages, public.ai_usage, public.ai_budgets to authenticated;
grant select on public.report_versions, public.report_exports to climact_worker;
grant update (status, storage_path, sha256) on public.report_exports to climact_worker;
grant execute on function private.approve_report(uuid, int), public.approve_report(uuid, int),
  private.ai_project_ids() to authenticated;
