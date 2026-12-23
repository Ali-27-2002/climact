-- Module 3 · Answers to a form, and the photos that belong to them. Review follows in its own migration.

create table public.submissions (
  id              uuid primary key,  -- made by the device that collects, so sending again is recognised
  organization_id uuid not null,
  project_id      uuid not null,
  form_version_id uuid not null,
  site_id         uuid,
  collected_by    uuid references auth.users (id) on delete set null,
  collected_at    timestamptz not null,                 -- the device's clock: when it happened in the field
  received_at     timestamptz not null default now(),   -- the server's clock: when it reached us
  -- By question key. The shape is described and checked in packages/forms; a photo question lists the ids of its photos.
  answers         jsonb not null check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 500000),
  unique (project_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, form_version_id) references public.form_versions (project_id, id),
  foreign key (project_id, site_id) references public.sites (project_id, id) on delete set null (site_id)
);
create index on public.submissions (project_id, received_at desc);
create index on public.submissions (form_version_id);
create index on public.submissions (collected_by);
create index on public.submissions (organization_id);

create table public.submission_photos (
  id              uuid primary key,  -- made by the device; the answers name it before the file arrives
  organization_id uuid not null,
  project_id      uuid not null,
  submission_id   uuid not null,
  question_key    text not null,
  -- Worked out here, so a row can never point at another project's file.
  storage_path    text not null unique generated always as
                  (organization_id::text || '/' || project_id::text || '/' || submission_id::text || '/' || id::text) stored,
  created_at      timestamptz not null default now(),
  uploaded_at     timestamptz,       -- empty until the file has arrived
  size_bytes      bigint check (size_bytes > 0),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, submission_id) references public.submissions (project_id, id) on delete cascade,
  check ((uploaded_at is null) = (size_bytes is null))
);
create index on public.submission_photos (project_id, submission_id);
create index on public.submission_photos (organization_id);

-- ---------------------------------------------------------------- rules

-- A submission tells itself who sent it and when; the log keeps what happens to it afterwards, without the answers.
create trigger audit after update or delete on public.submissions
  for each row execute function private.audit_row('answers');

-- The only way in for field data. Safe to call again with the same content. Answers:
--   created | duplicate (already stored, the same) | conflict (already stored, different: nothing is overwritten)
create function private.save_submission(p_id uuid, p_version uuid, p_site uuid, p_collected_at timestamptz, p_answers jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_version public.form_versions;
  v_old     public.submissions;
begin
  select * into v_version from public.form_versions
  where id = p_version and published_at is not null and project_id in (select private.project_ids_with('submission.create'));
  if v_version.id is null then raise exception 'form not available' using errcode = '42501'; end if;

  insert into public.submissions (id, organization_id, project_id, form_version_id, site_id, collected_by, collected_at, answers)
  values (p_id, v_version.organization_id, v_version.project_id, v_version.id, p_site, auth.uid(), p_collected_at, p_answers)
  on conflict (id) do nothing;
  if found then return 'created'; end if;

  select * into v_old from public.submissions where id = p_id;
  if v_old.collected_by is distinct from auth.uid() or v_old.project_id <> v_version.project_id then
    raise exception 'form not available' using errcode = '42501';  -- does not tell that the id is someone else's
  end if;
  if (v_old.answers, v_old.site_id, v_old.form_version_id) is not distinct from (p_answers, p_site, p_version) then
    return 'duplicate';
  end if;
  return 'conflict';
end $$;
create function public.save_submission(p_id uuid, p_version uuid, p_site uuid, p_collected_at timestamptz, p_answers jsonb) returns text
language sql security invoker set search_path = '' as $$
  select private.save_submission(p_id, p_version, p_site, p_collected_at, p_answers) $$;

-- The photo has arrived: its size is read from storage. Safe to call again.
create function private.finish_photo(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.submission_photos p
  set uploaded_at = coalesce(p.uploaded_at, clock_timestamp()), size_bytes = (o.metadata ->> 'size')::bigint
  from storage.objects o, public.submissions s
  where p.id = p_id and s.id = p.submission_id and s.collected_by = (select auth.uid())
    and p.project_id in (select private.project_ids_with('submission.create'))
    and o.bucket_id = 'photos' and o.name = p.storage_path;
  if not found then raise exception 'photo not found' using errcode = 'P0002'; end if;
end $$;
create function public.finish_photo(p_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.finish_photo(p_id) $$;

-- ---------------------------------------------------------------- row level security

alter table public.submissions       enable row level security;
alter table public.submission_photos enable row level security;

-- Collectors see what they sent themselves; viewers see nothing, since answers can be personal.
create policy select_submission on public.submissions for select to authenticated
  using (project_id in (select private.project_ids_with('submission.read_all'))
         or (collected_by = (select auth.uid()) and project_id in (select private.project_ids_with('submission.create'))));

-- The submissions asked for here are filtered by the rule above.
create policy select_photo on public.submission_photos for select to authenticated
  using (submission_id in (select s.id from public.submissions s));
-- Only photos that the answers name, so nothing can be added to a submission later.
create policy insert_photo on public.submission_photos for insert to authenticated
  with check (project_id in (select private.project_ids_with('submission.create'))
              and exists (select 1 from public.submissions s
                          where s.id = submission_id and s.collected_by = (select auth.uid())
                            and jsonb_typeof(s.answers -> question_key) = 'array'
                            and s.answers -> question_key ? submission_photos.id::text));

-- ---------------------------------------------------------------- grants
-- Nobody changes or deletes field data directly.

grant select on public.submissions, public.submission_photos to authenticated;
grant insert (id, organization_id, project_id, submission_id, question_key) on public.submission_photos to authenticated;
grant execute on function
  private.save_submission(uuid, uuid, uuid, timestamptz, jsonb), public.save_submission(uuid, uuid, uuid, timestamptz, jsonb),
  private.finish_photo(uuid), public.finish_photo(uuid) to authenticated;

-- ---------------------------------------------------------------- the files
-- Private, like documents. Photos are made smaller and turned into JPEG before they are sent, which also removes
-- the place and the device that a camera writes into them.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 10485760, array['image/jpeg']);

-- The rows asked for here are themselves filtered by the rules above. There is no rule for changing or removing a photo.
create policy photos_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and exists (select 1 from public.submission_photos p where p.storage_path = objects.name));
create policy photos_add on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and exists (
    select 1 from public.submission_photos p join public.submissions s on s.id = p.submission_id
    where p.storage_path = objects.name and p.uploaded_at is null and s.collected_by = (select auth.uid())
      and p.project_id in (select private.project_ids_with('submission.create'))));
