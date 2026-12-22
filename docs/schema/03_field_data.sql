-- CLIMACT schema design · 03 Field data: forms, versions, submissions, review, media
-- Status: DESIGN DRAFT (Modules 3 and 4). Depends on 01-02.

create table public.forms (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  name            text not null,
  name_ar         text,
  status          text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade
);
create index on public.forms (organization_id);

-- A published version never changes, so every answer can always be read against the exact
-- questions the collector saw. Editing a form means publishing a new version.
create table public.form_versions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  form_id         uuid not null,
  version         int not null check (version > 0),
  definition      jsonb not null check (jsonb_typeof(definition) = 'object'),
  published_at    timestamptz,
  published_by    uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, id),
  unique (form_id, version),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, form_id) references public.forms (project_id, id) on delete cascade
);
create index on public.form_versions (organization_id);

create table public.submissions (
  id                  uuid primary key,  -- generated on the device; makes every retry idempotent
  organization_id     uuid not null,
  project_id          uuid not null,
  form_version_id     uuid not null,
  site_id             uuid,
  collected_by        uuid references auth.users (id) on delete set null,
  device_id           text,
  collected_at        timestamptz not null,                 -- device clock: when it happened in the field
  received_at         timestamptz not null default now(),   -- server clock: when it reached us
  location            extensions.geometry(Point, 4326),
  location_accuracy_m real check (location_accuracy_m >= 0),
  location_source     text not null default 'none' check (location_source in ('gnss', 'manual', 'none')),
  answers             jsonb not null check (jsonb_typeof(answers) = 'object'),
  revision            int not null default 1,
  status              text not null default 'submitted' check (status in ('submitted', 'approved', 'returned', 'rejected')),
  reviewed_by         uuid references auth.users (id) on delete set null,
  reviewed_at         timestamptz,
  review_note         text,
  updated_at          timestamptz not null default now(),
  unique (project_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, form_version_id) references public.form_versions (project_id, id),
  foreign key (project_id, site_id) references public.sites (project_id, id) on delete set null (site_id),
  check ((location is null) = (location_source = 'none')),
  check (location_source <> 'gnss' or location_accuracy_m is not null)
);
create index on public.submissions (project_id, status, received_at desc);
create index on public.submissions (form_version_id);
create index on public.submissions (collected_by);
create index on public.submissions (organization_id);
create index on public.submissions using gist (location);

-- What the answers were before each correction.
create table public.submission_revisions (
  submission_id   uuid not null,
  revision        int not null,
  organization_id uuid not null,
  project_id      uuid not null,
  answers         jsonb not null,
  review_note     text,
  replaced_at     timestamptz not null default now(),
  replaced_by     uuid,
  primary key (submission_id, revision),
  foreign key (project_id, submission_id) references public.submissions (project_id, id) on delete cascade
);
create index on public.submission_revisions (organization_id);

create table public.submission_media (
  id              uuid primary key,  -- generated on the device
  organization_id uuid not null,
  project_id      uuid not null,
  submission_id   uuid not null,
  question_key    text not null,
  storage_path    text not null unique,
  mime_type       text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'audio/mp4', 'application/pdf')),
  size_bytes      bigint not null check (size_bytes between 1 and 26214400),
  sha256          text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_at     timestamptz,       -- null until the binary has arrived and its hash matched
  created_at      timestamptz not null default now(),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, submission_id) references public.submissions (project_id, id) on delete cascade,
  check (storage_path = organization_id || '/' || project_id || '/' || submission_id || '/' || id)
);
create index on public.submission_media (project_id, submission_id);
create index on public.submission_media (organization_id);

-- ---------------------------------------------------------------- rules

create function private.lock_published_form() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.published_at is not null and to_jsonb(old) - 'published_by' <> to_jsonb(new) - 'published_by' then
    raise exception 'a published form version cannot be changed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger lock_published before update on public.form_versions
  for each row execute function private.lock_published_form();

create trigger touch before update on public.forms         for each row execute function private.touch_updated_at();
create trigger touch before update on public.form_versions for each row execute function private.touch_updated_at();
create trigger touch before update on public.submissions   for each row execute function private.touch_updated_at();
-- Answers can hold personal data, so the audit trail records that they changed, not their content.
create trigger audit after update or delete on public.submissions
  for each row execute function private.audit_row('answers', 'location');
create trigger audit after insert or update or delete on public.form_versions
  for each row execute function private.audit_row('definition');

-- The single entry point for field data, used by the mobile sync endpoint and the web form.
-- Safe to call any number of times with the same payload. Outcomes:
--   created | duplicate (already stored, identical) | revised (correction of a returned submission)
--   conflict (already stored, different, and not open for correction: the device keeps its copy)
create function private.save_submission(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id      uuid := (p ->> 'id')::uuid;
  v_version public.form_versions;
  v_old     public.submissions;
  v_loc     extensions.geometry := case when p ? 'longitude' and p ->> 'longitude' is not null then
              extensions.st_setsrid(extensions.st_makepoint((p ->> 'longitude')::float8, (p ->> 'latitude')::float8), 4326) end;
begin
  select * into v_version from public.form_versions
  where id = (p ->> 'form_version_id')::uuid and published_at is not null
    and project_id in (select private.project_ids_with('submission.create'));
  if v_version.id is null then raise exception 'form not available' using errcode = '42501'; end if;

  insert into public.submissions (id, organization_id, project_id, form_version_id, site_id, collected_by, device_id,
    collected_at, location, location_accuracy_m, location_source, answers)
  values (v_id, v_version.organization_id, v_version.project_id, v_version.id, (p ->> 'site_id')::uuid, auth.uid(),
    p ->> 'device_id', (p ->> 'collected_at')::timestamptz, v_loc, (p ->> 'location_accuracy_m')::real,
    coalesce(p ->> 'location_source', 'none'), p -> 'answers')
  on conflict (id) do nothing;
  if found then return jsonb_build_object('outcome', 'created', 'revision', 1); end if;

  select * into v_old from public.submissions where id = v_id for update;
  if v_old.collected_by is distinct from auth.uid() or v_old.project_id <> v_version.project_id then
    raise exception 'form not available' using errcode = '42501';  -- do not reveal someone else's id
  end if;
  if v_old.answers = p -> 'answers' then
    return jsonb_build_object('outcome', 'duplicate', 'revision', v_old.revision);
  end if;
  if v_old.status <> 'returned' then
    return jsonb_build_object('outcome', 'conflict', 'revision', v_old.revision, 'status', v_old.status);
  end if;

  insert into public.submission_revisions (submission_id, revision, organization_id, project_id, answers, review_note, replaced_by)
  values (v_old.id, v_old.revision, v_old.organization_id, v_old.project_id, v_old.answers, v_old.review_note, auth.uid());
  update public.submissions
  set answers = p -> 'answers', form_version_id = v_version.id, revision = v_old.revision + 1, status = 'submitted',
      reviewed_by = null, reviewed_at = null, review_note = null
  where id = v_old.id;
  return jsonb_build_object('outcome', 'revised', 'revision', v_old.revision + 1);
end $$;
create function public.save_submission(p jsonb) returns jsonb
language sql security invoker set search_path = '' as $$ select private.save_submission(p) $$;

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
    raise exception 'submission changed since it was opened' using errcode = '40001'; end if;
  if v.collected_by = auth.uid()
     and (select require_independent_review from public.projects where id = v.project_id) then
    raise exception 'collectors cannot review their own submission' using errcode = '42501'; end if;
  update public.submissions
  set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note where id = p_id;
end $$;
create function public.review_submission(p_id uuid, p_revision int, p_decision text, p_note text default null) returns void
language sql security invoker set search_path = '' as $$ select private.review_submission(p_id, p_revision, p_decision, p_note) $$;

-- ---------------------------------------------------------------- row level security

alter table public.forms                enable row level security;
alter table public.form_versions        enable row level security;
alter table public.submissions          enable row level security;
alter table public.submission_revisions enable row level security;
alter table public.submission_media     enable row level security;

create policy select_form on public.forms for select to authenticated
  using (project_id in (select private.project_ids_with('submission.create')));
create policy insert_form on public.forms for insert to authenticated
  with check (project_id in (select private.project_ids_with('form.write')));
create policy update_form on public.forms for update to authenticated
  using (project_id in (select private.project_ids_with('form.write')))
  with check (project_id in (select private.project_ids_with('form.write')));

create policy select_version on public.form_versions for select to authenticated
  using ((published_at is not null and project_id in (select private.project_ids_with('submission.create')))
         or project_id in (select private.project_ids_with('form.write')));
create policy insert_version on public.form_versions for insert to authenticated
  with check (project_id in (select private.project_ids_with('form.write')));
create policy update_version on public.form_versions for update to authenticated
  using (project_id in (select private.project_ids_with('form.write')))
  with check (project_id in (select private.project_ids_with('form.write')));

-- Collectors see their own submissions; MEAL staff see all; viewers see none (they may hold personal data).
create policy select_submission on public.submissions for select to authenticated
  using (project_id in (select private.project_ids_with('submission.read_all'))
         or (collected_by = (select auth.uid()) and project_id in (select private.project_ids_with('submission.create'))));
create policy select_revision on public.submission_revisions for select to authenticated
  using (project_id in (select private.project_ids_with('submission.read_all')));
create policy select_media on public.submission_media for select to authenticated
  using (submission_id in (select id from public.submissions));
create policy insert_media on public.submission_media for insert to authenticated
  with check (submission_id in (select id from public.submissions
                                where collected_by = (select auth.uid()) and status in ('submitted', 'returned')));

grant select, insert on public.forms, public.form_versions to authenticated;
grant update (name, name_ar, status) on public.forms to authenticated;
grant update (definition, published_at, published_by) on public.form_versions to authenticated;
grant select on public.submissions, public.submission_revisions, public.submission_media to authenticated;
grant insert (id, organization_id, project_id, submission_id, question_key, storage_path, mime_type, size_bytes, sha256)
  on public.submission_media to authenticated;  -- uploaded_at is set by the server after the hash check
grant execute on function private.save_submission(jsonb), public.save_submission(jsonb),
  private.review_submission(uuid, int, text, text), public.review_submission(uuid, int, text, text) to authenticated;
