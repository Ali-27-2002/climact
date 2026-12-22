-- CLIMACT schema design · 07 Notifications (tasks themselves are in 02)
-- Status: DESIGN DRAFT (Module 9). Depends on 01-02.

create table public.notifications (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  user_id         uuid not null,
  kind            text not null check (kind in
                  ('task_assigned', 'task_due', 'submission_returned', 'report_ready', 'climate_data_updated')),
  params          jsonb not null default '{}',  -- ids and names; text is rendered in the reader's language
  read_at         timestamptz,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, user_id) references public.organization_members (organization_id, user_id) on delete cascade
);
create index on public.notifications (user_id, created_at desc);
create index on public.notifications (organization_id, user_id);

create table public.notification_preferences (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind    text not null,
  channel text not null check (channel in ('email', 'push')),
  enabled boolean not null,
  primary key (user_id, kind, channel)
);

create table public.push_devices (
  token        text primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  platform     text not null check (platform in ('android', 'ios')),
  last_seen_at timestamptz not null default now()
);
create index on public.push_devices (user_id);

alter table public.notifications            enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.push_devices             enable row level security;

create policy own_read on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and organization_id in (select private.org_ids_with('org.access')));
create policy own_mark on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.notification_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own on public.push_devices for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select, insert, update, delete on public.notification_preferences, public.push_devices to authenticated;
