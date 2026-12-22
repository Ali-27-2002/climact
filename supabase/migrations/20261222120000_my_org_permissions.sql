-- What the signed-in person may do in one organization, so pages offer only what will work.
-- Display only: every policy still decides for itself. Built on org_ids_with, so suspension and
-- the multi-factor rule apply here without being written twice.

create function private.my_org_permissions(p_org uuid) returns setof text
language sql stable security definer set search_path = '' as $$
  select p.permission
  from (select distinct permission from private.org_role_permissions) p
  where p_org in (select private.org_ids_with(p.permission))
$$;

create function public.my_org_permissions(p_org uuid) returns setof text
language sql stable security invoker set search_path = '' as $$ select private.my_org_permissions(p_org) $$;

grant execute on function private.my_org_permissions(uuid), public.my_org_permissions(uuid) to authenticated;
