-- CLIMACT schema design · 03 Field data: review and corrections. Forms, submissions and photos are migrations already.
-- Status: DESIGN DRAFT (Module 3 step 3). Depends on 01-02.

alter table public.submissions
  add column revision    int not null default 1,
  add column status      text not null default 'submitted' check (status in ('submitted', 'approved', 'returned', 'rejected')),
  add column reviewed_by uuid references auth.users (id) on delete set null,
  add column reviewed_at timestamptz,
  add column review_note text,
  add column updated_at  timestamptz not null default now();
create index on public.submissions (project_id, status, received_at desc);
create trigger touch before update on public.submissions for each row execute function private.touch_updated_at();

-- What the answers were before each correction.
create table public.submission_revisions (
  submission_id   uuid not null,
  revision        int not null,
  organization_id uuid not null,
  project_id      uuid not null,
  form_version_id uuid not null,
  site_id         uuid,
  answers         jsonb not null,
  review_note     text,
  replaced_at     timestamptz not null default now(),
  replaced_by     uuid,
  primary key (submission_id, revision),
  foreign key (project_id, submission_id) references public.submissions (project_id, id) on delete cascade
);
create index on public.submission_revisions (organization_id);

-- ---------------------------------------------------------------- rules

-- As before, and a submission that was returned takes a correction: revised.
create or replace function private.save_submission(p_id uuid, p_version uuid, p_site uuid, p_collected_at timestamptz, p_answers jsonb) returns text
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

  select * into v_old from public.submissions where id = p_id for update;
  if v_old.collected_by is distinct from auth.uid() or v_old.project_id <> v_version.project_id then
    raise exception 'form not available' using errcode = '42501';
  end if;
  if (v_old.answers, v_old.site_id, v_old.form_version_id) is not distinct from (p_answers, p_site, p_version) then
    return 'duplicate';
  end if;
  if v_old.status <> 'returned' then return 'conflict'; end if;

  insert into public.submission_revisions
    (submission_id, revision, organization_id, project_id, form_version_id, site_id, answers, review_note, replaced_by)
  values (v_old.id, v_old.revision, v_old.organization_id, v_old.project_id, v_old.form_version_id, v_old.site_id, v_old.answers,
    v_old.review_note, auth.uid());
  update public.submissions
  set answers = p_answers, site_id = p_site, form_version_id = v_version.id, revision = v_old.revision + 1, status = 'submitted',
      reviewed_by = null, reviewed_at = null, review_note = null
  where id = v_old.id;
  return 'revised';
end $$;

-- p_revision guards against approving a version the reviewer did not see.
create function private.review_submission(p_id uuid, p_revision int, p_decision text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.submissions;
begin
  if p_decision not in ('approved', 'returned', 'rejected') then
    raise exception 'unknown decision' using errcode = '22023'; end if;
  if p_decision <> 'approved' and coalesce(trim(p_note), '') = '' then
    raise exception 'a note is required' using errcode = '22023'; end if;
  select * into v from public.submissions
  where id = p_id and project_id in (select private.project_ids_with('submission.review')) for update;
  if v.id is null then raise exception 'submission not found' using errcode = 'P0002'; end if;
  if v.status <> 'submitted' or v.revision <> p_revision then
    raise exception 'submission changed since it was opened' using errcode = '55000'; end if;
  if v.collected_by = auth.uid()
     and (select require_independent_review from public.projects where id = v.project_id) then
    raise exception 'collectors cannot review their own submission' using errcode = '42501'; end if;
  update public.submissions
  set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note where id = p_id;
end $$;
create function public.review_submission(p_id uuid, p_revision int, p_decision text, p_note text default null) returns void
language sql security invoker set search_path = '' as $$ select private.review_submission(p_id, p_revision, p_decision, p_note) $$;

-- ---------------------------------------------------------------- row level security

alter table public.submission_revisions enable row level security;
create policy select_revision on public.submission_revisions for select to authenticated
  using (project_id in (select private.project_ids_with('submission.read_all')));

grant select on public.submission_revisions to authenticated;
grant execute on function private.review_submission(uuid, int, text, text), public.review_submission(uuid, int, text, text) to authenticated;
