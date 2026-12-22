-- Whoever has set up an authenticator app must have used it in this session. Enforced here as well as in
-- the pages, because a stolen password alone is enough to call the Data API directly.

create function private.second_factor_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors where user_id = (select auth.uid()) and status = 'verified')
$$;
grant execute on function private.second_factor_ok() to authenticated;

-- Same as before plus the last condition. Every organization table depends on this function.
create or replace function private.org_ids_with(p_permission text) returns setof uuid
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
    and (select private.second_factor_ok())
$$;

-- These two tables also have policies that look only at the person's own id.
create policy second_factor on public.profiles as restrictive for all to authenticated
  using ((select private.second_factor_ok()));
create policy second_factor on public.organization_members as restrictive for all to authenticated
  using ((select private.second_factor_ok()));
