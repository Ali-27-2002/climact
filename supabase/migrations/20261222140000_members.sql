-- Two answers the member pages need and no table gives.

-- Email addresses of an organization's members, only for those who manage them: names are chosen freely,
-- so a name alone does not say whose access is being changed.
create function private.org_member_emails(p_org uuid) returns table (user_id uuid, email text)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text
  from public.organization_members m join auth.users u on u.id = m.user_id
  where m.organization_id = p_org and p_org in (select private.org_ids_with('member.manage'))
$$;
create function public.org_member_emails(p_org uuid) returns table (user_id uuid, email text)
language sql stable security invoker set search_path = '' as $$ select * from private.org_member_emails(p_org) $$;

-- What an invitation is for, before accepting it. Same conditions as accept_invitation; anyone else gets nothing.
create function private.invitation_preview(p_token text) returns table (name text, name_ar text, slug text, role public.org_role)
language sql stable security definer set search_path = '' as $$
  select o.name, o.name_ar, o.slug, i.role
  from public.organization_invitations i
  join public.organizations o on o.id = i.organization_id
  join auth.users u on u.id = (select auth.uid()) and u.email_confirmed_at is not null and lower(u.email) = i.email
  where i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
    and i.accepted_at is null and i.revoked_at is null and i.expires_at >= now()
$$;
create function public.invitation_preview(p_token text) returns table (name text, name_ar text, slug text, role public.org_role)
language sql stable security invoker set search_path = '' as $$ select * from private.invitation_preview(p_token) $$;

grant execute on function private.org_member_emails(uuid), public.org_member_emails(uuid),
  private.invitation_preview(text), public.invitation_preview(text) to authenticated;
