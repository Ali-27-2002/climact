-- Module 1 · Core: tenancy, roles, invitations, audit
-- Target: Supabase Postgres 15+ (roles anon / authenticated / service_role and schema auth already exist).

create schema if not exists extensions;
create extension if not exists postgis with schema extensions;

-- "private" is never exposed through the Data API. SECURITY DEFINER code lives only here.
create schema if not exists private;

-- Supabase grants broad table access to API roles by default. Turn that off:
-- every table below must be granted explicitly, so a forgotten grant fails closed.
alter default privileges in schema public  revoke all on tables    from anon, authenticated;
alter default privileges in schema public  revoke all on sequences from anon, authenticated;
alter default privileges in schema public  revoke execute on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;

create type public.org_role     as enum ('owner', 'admin', 'member', 'guest');
create type public.project_role as enum ('manager', 'meal_officer', 'collector', 'viewer');

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id               uuid primary key references auth.users (id) on delete cascade,
  full_name        text not null default '',
  preferred_locale text not null default 'ar' check (preferred_locale in ('ar', 'en')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table public.organizations (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(trim(name)) between 2 and 200),
  name_ar        text,
  description    text check (length(description) <= 2000),
  website        text check (website ~ '^https?://'),
  slug           text not null unique check (slug ~ '^[a-z0-9](-?[a-z0-9])*$' and length(slug) between 3 and 60),
  kind           text not null check (kind in ('ngo', 'ingo', 'un_agency', 'university', 'government', 'research', 'other')),
  country_code   char(2) not null default 'IQ' check (country_code ~ '^[A-Z]{2}$'),
  default_locale text not null default 'ar' check (default_locale in ('ar', 'en')),
  timezone       text not null default 'Asia/Baghdad',
  status         text not null default 'active' check (status in ('active', 'suspended')),
  require_mfa    boolean not null default false,
  ai_enabled     boolean not null default false,  -- opt-in: sends organization data to an external processor
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  role            public.org_role not null,
  status          text not null default 'active' check (status in ('active', 'suspended')),
  joined_at       timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (organization_id, user_id)
);
create index on public.organization_members (user_id);

create table public.organization_invitations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email           text not null check (email = lower(email) and position('@' in email) > 1),
  role            public.org_role not null check (role <> 'owner'),  -- ownership is only ever transferred
  token_hash      text not null unique,                              -- SHA-256; the raw token is only in the email
  expires_at      timestamptz not null default now() + interval '7 days',
  accepted_at     timestamptz,
  revoked_at      timestamptz,
  invited_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);
create unique index on public.organization_invitations (organization_id, email)
  where accepted_at is null and revoked_at is null;

-- No foreign keys on purpose: the trail must outlive the rows (and people) it describes.
create table public.audit_log (
  id              bigint generated always as identity primary key,
  organization_id uuid not null,
  actor_id        uuid,
  actor_kind      text not null check (actor_kind in ('user', 'system')),
  action          text not null,
  table_name      text not null,
  record_id       text not null,
  old_data        jsonb,
  new_data        jsonb,
  created_at      timestamptz not null default now()
);
create index on public.audit_log (organization_id, created_at desc);
create index on public.audit_log (organization_id, table_name, record_id);

-- ---------------------------------------------------------------- permissions
-- Code and policies check permissions, never role names. Changing what a role can do is a data change.

create table private.org_role_permissions (
  role       public.org_role not null,
  permission text not null,
  primary key (role, permission)
);
create table private.project_role_permissions (
  role       public.project_role not null,
  permission text not null,
  primary key (role, permission)
);

insert into private.project_role_permissions (role, permission)
select 'manager'::public.project_role, p from unnest(array[
  'project.read', 'project.update', 'project.member.manage', 'site.write', 'plan.write',
  'form.write', 'submission.create', 'submission.read_all', 'submission.review',
  'framework.write', 'measurement.write', 'measurement.verify',
  'report.write', 'report.approve', 'ai.use']) p
union all
select 'meal_officer', p from unnest(array[
  'project.read', 'site.write', 'form.write', 'submission.create', 'submission.read_all', 'submission.review',
  'framework.write', 'measurement.write', 'measurement.verify', 'report.write', 'ai.use']) p
union all
select 'collector', p from unnest(array['project.read', 'submission.create']) p
union all
select 'viewer', p from unnest(array['project.read']) p;

-- org.read   = may see that the organization exists (works while suspended / before MFA step-up)
-- org.access = may use it at all (blocked while suspended / before MFA step-up)
insert into private.org_role_permissions (role, permission)
select r, p from unnest(array['owner', 'admin', 'member', 'guest']::public.org_role[]) r,
                 unnest(array['org.read', 'org.access']) p
union all
select r, 'member.read' from unnest(array['owner', 'admin', 'member']::public.org_role[]) r
union all
select r, p from unnest(array['owner', 'admin']::public.org_role[]) r,
                 unnest(array['org.update', 'member.manage', 'project.create', 'audit.read', 'usage.read']) p
union all
select 'owner', 'owner.manage'
union all  -- owners and admins hold every project permission on every project of their organization
select r, p.permission from unnest(array['owner', 'admin']::public.org_role[]) r,
                            private.project_role_permissions p where p.role = 'manager';

-- Set-returning so a policy can say "organization_id in (select ...)": Postgres evaluates it once
-- per statement instead of once per row. Membership is read live, so removal takes effect immediately.
create function private.org_ids_with(p_permission text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.organization_id
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  join private.org_role_permissions rp on rp.role = m.role and rp.permission = p_permission
  where m.user_id = (select auth.uid())
    and m.status = 'active'
    and (p_permission = 'org.read'
         or (o.status = 'active'
             and (not o.require_mfa or coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2')))
$$;

-- ---------------------------------------------------------------- shared triggers

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;

-- Usage: create trigger ... execute function private.audit_row('col_to_redact', ...)
create function private.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_col text;
begin
  if tg_op = 'UPDATE' and v_old - 'updated_at' = v_new - 'updated_at' then
    return null;
  end if;
  foreach v_col in array coalesce(tg_argv, '{}') loop  -- tg_argv is NULL when no argument is given
    if v_old ? v_col then v_old := v_old || jsonb_build_object(v_col, '[redacted]'); end if;
    if v_new ? v_col then v_new := v_new || jsonb_build_object(v_col, '[redacted]'); end if;
  end loop;
  insert into public.audit_log
    (organization_id, actor_id, actor_kind, action, table_name, record_id, old_data, new_data)
  values (
    case when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid else (v_row ->> 'organization_id')::uuid end,
    auth.uid(),
    case when auth.uid() is null then 'system' else 'user' end,
    lower(tg_op), tg_table_name,
    coalesce(v_row ->> 'id', concat_ws(':', v_row ->> 'project_id', v_row ->> 'user_id')),
    v_old, v_new);
  return null;
end $$;

-- Arguments name the "who did it" columns: deleting an account nulls those, which must stay possible.
create function private.reject_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(old) - tg_argv = to_jsonb(new) - tg_argv then return new; end if;
  raise exception '% rows are immutable', tg_table_name using errcode = '42501';
end $$;

-- An organization must always keep one active owner. Row lock serializes concurrent demotions.
create function private.protect_last_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'owner' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'owner' or new.status <> 'active') then
    perform 1 from public.organizations where id = old.organization_id for update;
    if found and not exists (
      select 1 from public.organization_members
      where organization_id = old.organization_id and user_id <> old.user_id
        and role = 'owner' and status = 'active') then
      raise exception 'organization must keep at least one active owner' using errcode = '23514';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, preferred_locale)
  values (new.id,
          coalesce(new.raw_user_meta_data ->> 'full_name', ''),
          case when new.raw_user_meta_data ->> 'locale' = 'en' then 'en' else 'ar' end);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();
create trigger protect_last_owner before update or delete on public.organization_members
  for each row execute function private.protect_last_owner();
create trigger touch before update on public.profiles             for each row execute function private.touch_updated_at();
create trigger touch before update on public.organizations        for each row execute function private.touch_updated_at();
create trigger touch before update on public.organization_members for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.organizations
  for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.organization_members
  for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.organization_invitations
  for each row execute function private.audit_row('token_hash');
create trigger immutable before update or delete on public.audit_log
  for each row execute function private.reject_change();

-- ---------------------------------------------------------------- operations
-- Public wrappers are SECURITY INVOKER; the privileged body stays in "private".

create function private.create_organization(p_name text, p_slug text, p_kind text, p_country char(2)) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  insert into public.organizations (name, slug, kind, country_code, created_by)
  values (p_name, p_slug, p_kind, p_country, auth.uid()) returning id into v_id;
  insert into public.organization_members (organization_id, user_id, role) values (v_id, auth.uid(), 'owner');
  return v_id;
end $$;

create function public.create_organization(p_name text, p_slug text, p_kind text, p_country char(2) default 'IQ') returns uuid
language sql security invoker set search_path = '' as $$ select private.create_organization(p_name, p_slug, p_kind, p_country) $$;

create function private.accept_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_inv   public.organization_invitations;
  v_email text;
begin
  select lower(email) into v_email from auth.users where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then raise exception 'a confirmed account is required' using errcode = '42501'; end if;

  select * into v_inv from public.organization_invitations
  where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') for update;

  -- One message for every failure, so a caller cannot probe which tokens or addresses exist.
  if v_inv.id is null or v_inv.accepted_at is not null or v_inv.revoked_at is not null
     or v_inv.expires_at < now() or v_inv.email <> v_email then
    raise exception 'invitation is not valid' using errcode = '22023';
  end if;

  insert into public.organization_members (organization_id, user_id, role)
  values (v_inv.organization_id, auth.uid(), v_inv.role)
  on conflict (organization_id, user_id) do nothing;  -- never changes the role of an existing member
  update public.organization_invitations set accepted_at = now() where id = v_inv.id;
  return v_inv.organization_id;
end $$;

create function public.accept_invitation(p_token text) returns uuid
language sql security invoker set search_path = '' as $$ select private.accept_invitation(p_token) $$;

-- ---------------------------------------------------------------- row level security

alter table public.profiles                 enable row level security;
alter table public.organizations            enable row level security;
alter table public.organization_members     enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.audit_log                enable row level security;
alter table private.org_role_permissions     enable row level security;
alter table private.project_role_permissions enable row level security;

create function private.visible_user_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select user_id from public.organization_members
  where organization_id in (select private.org_ids_with('member.read'))
$$;

create policy select_visible on public.profiles for select to authenticated
  using (id = (select auth.uid()) or id in (select private.visible_user_ids()));
create policy update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy select_member on public.organizations for select to authenticated
  using (id in (select private.org_ids_with('org.read')));
create policy update_admin on public.organizations for update to authenticated
  using (id in (select private.org_ids_with('org.update')))
  with check (id in (select private.org_ids_with('org.update')));

create policy select_members on public.organization_members for select to authenticated
  using (user_id = (select auth.uid()) or organization_id in (select private.org_ids_with('member.read')));
-- Admins manage everyone except owners; only an owner can create, change or remove an owner.
create policy update_members on public.organization_members for update to authenticated
  using (organization_id in (select private.org_ids_with('member.manage'))
         and (role <> 'owner' or organization_id in (select private.org_ids_with('owner.manage'))))
  with check (organization_id in (select private.org_ids_with('member.manage'))
         and (role <> 'owner' or organization_id in (select private.org_ids_with('owner.manage'))));
create policy delete_members on public.organization_members for delete to authenticated
  using (user_id = (select auth.uid())  -- anyone may leave
         or (organization_id in (select private.org_ids_with('member.manage'))
             and (role <> 'owner' or organization_id in (select private.org_ids_with('owner.manage')))));

create policy select_invites on public.organization_invitations for select to authenticated
  using (organization_id in (select private.org_ids_with('member.manage')));
create policy insert_invites on public.organization_invitations for insert to authenticated
  with check (organization_id in (select private.org_ids_with('member.manage')) and invited_by = (select auth.uid()));
create policy revoke_invites on public.organization_invitations for update to authenticated
  using (organization_id in (select private.org_ids_with('member.manage')))
  with check (organization_id in (select private.org_ids_with('member.manage')));

create policy select_audit on public.audit_log for select to authenticated
  using (organization_id in (select private.org_ids_with('audit.read')));

-- ---------------------------------------------------------------- grants (column level where it matters)

grant usage on schema private to authenticated;
grant select on public.profiles, public.organizations, public.organization_members, public.audit_log to authenticated;
grant update (full_name, preferred_locale) on public.profiles to authenticated;
grant update (name, name_ar, description, website, kind, country_code, default_locale, timezone, require_mfa, ai_enabled)
  on public.organizations to authenticated;                       -- "status" is platform-operator only
grant update (role, status) on public.organization_members to authenticated;
grant delete on public.organization_members to authenticated;
grant select (id, organization_id, email, role, expires_at, accepted_at, revoked_at, invited_by, created_at)
  on public.organization_invitations to authenticated;            -- token_hash is never readable
grant insert (organization_id, email, role, token_hash, invited_by) on public.organization_invitations to authenticated;
grant update (revoked_at) on public.organization_invitations to authenticated;

grant execute on function private.org_ids_with(text), private.visible_user_ids(),
  private.create_organization(text, text, text, char), public.create_organization(text, text, text, char),
  private.accept_invitation(text), public.accept_invitation(text) to authenticated;
