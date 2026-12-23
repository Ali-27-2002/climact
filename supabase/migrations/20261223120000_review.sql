-- Module 3 · Review of answers: approve, return for correction, reject. A correction keeps what was there before.

alter table public.submissions
  add column revision    int not null default 1,
  add column status      text not null default 'submitted' check (status in ('submitted', 'approved', 'returned', 'rejected')),
  add column reviewed_by uuid references auth.users (id) on delete set null,
  add column reviewed_at timestamptz,
  add column review_note text check (length(review_note) <= 2000);
create index on public.submissions (project_id, status, received_at desc);
create index on public.submissions (reviewed_by);

-- What the answers were before each correction, and why they were returned.
create table public.submission_revisions (
  submission_id   uuid not null,
  revision        int not null,
  organization_id uuid not null,
  project_id      uuid not null,
  site_id         uuid,
  answers         jsonb not null,
  reviewed_by     uuid references auth.users (id) on delete set null,
  reviewed_at     timestamptz,
  review_note     text,
  replaced_at     timestamptz not null default now(),
  primary key (submission_id, revision),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, submission_id) references public.submissions (project_id, id) on delete cascade,
  foreign key (project_id, site_id) references public.sites (project_id, id) on delete set null (site_id)
);
create index on public.submission_revisions (organization_id);
create index on public.submission_revisions (project_id, submission_id);
create index on public.submission_revisions (reviewed_by);

-- ---------------------------------------------------------------- rules

-- The log tells who decided what and when. A note can repeat an answer, so it stays out as well.
drop trigger audit on public.submissions;
create trigger audit after update or delete on public.submissions
  for each row execute function private.audit_row('answers', 'review_note');

-- As before, and p_corrects names the returned revision that these answers replace. Answers:
--   created | revised | duplicate (already stored, the same) | conflict (nothing is overwritten)
-- Sending again without p_corrects is never taken for a correction, however late it arrives.
drop function public.save_submission(uuid, uuid, uuid, timestamptz, jsonb);
drop function private.save_submission(uuid, uuid, uuid, timestamptz, jsonb);
create function private.save_submission(p_id uuid, p_version uuid, p_site uuid, p_collected_at timestamptz, p_answers jsonb, p_corrects int) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_version public.form_versions;
  v_old     public.submissions;
  v_same    boolean;
begin
  select * into v_version from public.form_versions
  where id = p_version and published_at is not null and project_id in (select private.project_ids_with('submission.create'));
  if v_version.id is null then raise exception 'form not available' using errcode = '42501'; end if;

  if p_corrects is null then
    insert into public.submissions (id, organization_id, project_id, form_version_id, site_id, collected_by, collected_at, answers)
    values (p_id, v_version.organization_id, v_version.project_id, v_version.id, p_site, auth.uid(), p_collected_at, p_answers)
    on conflict (id) do nothing;
    if found then return 'created'; end if;
  end if;

  select * into v_old from public.submissions where id = p_id for update;
  if v_old.id is null or v_old.collected_by is distinct from auth.uid() or v_old.project_id <> v_version.project_id then
    raise exception 'form not available' using errcode = '42501';  -- does not tell that the id is someone else's
  end if;
  v_same := (v_old.answers, v_old.site_id, v_old.form_version_id) is not distinct from (p_answers, p_site, p_version);
  if v_same and v_old.revision = coalesce(p_corrects + 1, 1) then return 'duplicate'; end if;
  -- A correction answers the same questions. Unchanged answers count too: the collector stands by them, or sent a missing photo.
  if p_corrects is null or v_old.status <> 'returned' or v_old.revision <> p_corrects or v_old.form_version_id <> p_version then
    return 'conflict';
  end if;

  insert into public.submission_revisions
    (submission_id, revision, organization_id, project_id, site_id, answers, reviewed_by, reviewed_at, review_note)
  values (v_old.id, v_old.revision, v_old.organization_id, v_old.project_id, v_old.site_id, v_old.answers,
    v_old.reviewed_by, v_old.reviewed_at, v_old.review_note);
  update public.submissions
  set answers = p_answers, site_id = p_site, revision = v_old.revision + 1, status = 'submitted',
      reviewed_by = null, reviewed_at = null, review_note = null
  where id = v_old.id;
  return 'revised';
end $$;
create function public.save_submission(p_id uuid, p_version uuid, p_site uuid, p_collected_at timestamptz, p_answers jsonb, p_corrects int default null) returns text
language sql security invoker set search_path = '' as $$
  select private.save_submission(p_id, p_version, p_site, p_collected_at, p_answers, p_corrects) $$;

-- p_revision and p_status are what the reviewer saw: nobody decides about answers, or over a decision, they have not seen.
-- A decision can be changed as long as there is a reason for it.
create function private.review_submission(p_id uuid, p_revision int, p_status text, p_decision text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v      public.submissions;
  v_note text := nullif(trim(p_note), '');
begin
  if p_decision is null or p_decision not in ('approved', 'returned', 'rejected') or p_decision = p_status then
    raise exception 'unknown decision' using errcode = '22023'; end if;
  select * into v from public.submissions
  where id = p_id and project_id in (select private.project_ids_with('submission.review')) for update;
  if v.id is null then raise exception 'submission not found' using errcode = 'P0002'; end if;
  if (v.revision, v.status) is distinct from (p_revision, p_status) then
    raise exception 'submission changed since it was opened' using errcode = '55000'; end if;
  if v_note is null and (p_decision <> 'approved' or v.status <> 'submitted') then
    raise exception 'a note is required' using errcode = '22023'; end if;
  if v.collected_by = auth.uid()
     and (select require_independent_review from public.projects where id = v.project_id) then
    raise exception 'collectors cannot review their own submission' using errcode = '42501'; end if;
  update public.submissions
  set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note where id = p_id;
end $$;
create function public.review_submission(p_id uuid, p_revision int, p_status text, p_decision text, p_note text default null) returns void
language sql security invoker set search_path = '' as $$
  select private.review_submission(p_id, p_revision, p_status, p_decision, p_note) $$;

-- Whether people may approve what they entered themselves is for the organization to say, not for the project's manager,
-- whose own work it is about.
create function private.set_independent_review(p_project uuid, p_required boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.projects set require_independent_review = p_required
  where id = p_project and organization_id in (select private.org_ids_with('org.update'));
  if not found then raise exception 'project not found' using errcode = 'P0002'; end if;
end $$;
create function public.set_independent_review(p_project uuid, p_required boolean) returns void
language sql security invoker set search_path = '' as $$ select private.set_independent_review(p_project, p_required) $$;

-- After a decision that ends the matter nothing is added, so what was approved stays what was seen.
create or replace function private.finish_photo(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.submission_photos p
  set uploaded_at = coalesce(p.uploaded_at, clock_timestamp()), size_bytes = (o.metadata ->> 'size')::bigint
  from storage.objects o, public.submissions s
  where p.id = p_id and s.id = p.submission_id and s.collected_by = (select auth.uid())
    and (p.uploaded_at is not null or s.status in ('submitted', 'returned'))
    and p.project_id in (select private.project_ids_with('submission.create'))
    and o.bucket_id = 'photos' and o.name = p.storage_path;
  if not found then raise exception 'photo not found' using errcode = 'P0002'; end if;
end $$;

-- ---------------------------------------------------------------- row level security

alter table public.submission_revisions enable row level security;
-- Whoever reads the answers reads what they were before. The submissions asked for here are filtered by their own rule.
create policy select_revision on public.submission_revisions for select to authenticated
  using (submission_id in (select s.id from public.submissions s));

alter policy insert_photo on public.submission_photos
  with check (project_id in (select private.project_ids_with('submission.create'))
              and exists (select 1 from public.submissions s
                          where s.id = submission_id and s.collected_by = (select auth.uid())
                            and s.status in ('submitted', 'returned')
                            and jsonb_typeof(s.answers -> question_key) = 'array'
                            and s.answers -> question_key ? submission_photos.id::text));
alter policy photos_add on storage.objects
  with check (bucket_id = 'photos' and exists (
    select 1 from public.submission_photos p join public.submissions s on s.id = p.submission_id
    where p.storage_path = objects.name and p.uploaded_at is null and s.collected_by = (select auth.uid())
      and s.status in ('submitted', 'returned')
      and p.project_id in (select private.project_ids_with('submission.create'))));

-- ---------------------------------------------------------------- grants

grant select on public.submission_revisions to authenticated;
grant execute on function
  private.save_submission(uuid, uuid, uuid, timestamptz, jsonb, int), public.save_submission(uuid, uuid, uuid, timestamptz, jsonb, int),
  private.review_submission(uuid, int, text, text, text), public.review_submission(uuid, int, text, text, text),
  private.set_independent_review(uuid, boolean), public.set_independent_review(uuid, boolean) to authenticated;
