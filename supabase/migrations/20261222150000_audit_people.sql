-- Who the audit log is about. People who left are no longer visible as members, but the log must still name them.
-- Everyone who can act in an organization joined it once, and joining is logged under their id. Anyone else is left out.
create function private.audit_people(p_org uuid, p_users uuid[]) returns table (user_id uuid, full_name text, email text)
language sql stable security definer set search_path = '' as $$
  select u.id, p.full_name, u.email::text
  from auth.users u join public.profiles p on p.id = u.id
  where u.id = any (p_users)
    and p_org in (select private.org_ids_with('audit.read'))
    and exists (select 1 from public.audit_log a
                where a.organization_id = p_org and a.table_name = 'organization_members' and a.record_id = u.id::text)
$$;
create function public.audit_people(p_org uuid, p_users uuid[]) returns table (user_id uuid, full_name text, email text)
language sql stable security invoker set search_path = '' as $$ select * from private.audit_people(p_org, p_users) $$;

grant execute on function private.audit_people(uuid, uuid[]), public.audit_people(uuid, uuid[]) to authenticated;

-- The page reads the newest entries first, a page at a time.
create index on public.audit_log (organization_id, id desc);
