-- Module 3 · Forms of a project and their versions. Submissions follow in their own migration.
--
-- A form has at most one draft: the version without a publishing date. Publishing freezes it, so every answer can
-- always be read against the exact questions the collector saw. Changing a form means publishing a new version.

create table public.forms (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  name            text not null check (length(trim(name)) between 2 and 300),
  name_ar         text check (length(trim(name_ar)) between 2 and 300),
  archived_at     timestamptz,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade
);
create index on public.forms (organization_id);

create table public.form_versions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  form_id         uuid not null,
  version         int not null check (version > 0),
  -- The shape is described and checked in packages/forms; the database keeps the outline and the size in bounds.
  definition      jsonb not null check (octet_length(definition::text) <= 500000),
  edits           int not null default 1,  -- counts saves of the draft, so nobody overwrites a colleague's unseen
  name            text,                    -- the form's names at the time of publishing
  name_ar         text,
  published_at    timestamptz,
  published_by    uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (project_id, id),
  unique (form_id, version),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, form_id) references public.forms (project_id, id) on delete cascade,
  constraint form_versions_outline check (
    case when jsonb_typeof(definition -> 'questions') = 'array'
         then published_at is null or jsonb_array_length(definition -> 'questions') > 0 else false end),
  check (published_at is null or name is not null)
);
create unique index form_versions_one_draft on public.form_versions (form_id) where published_at is null;
create index on public.form_versions (organization_id);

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

create trigger touch before update on public.forms for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.forms for each row execute function private.audit_row();
-- Saving a draft is not an event; publishing it is.
create trigger audit after update on public.form_versions for each row
  when (old.published_at is null and new.published_at is not null)
  execute function private.audit_row('definition');

-- The form, locked, if the signed-in person may write it.
create function private.form_to_write(p_form uuid) returns public.forms
language plpgsql security definer set search_path = '' as $$
declare v public.forms;
begin
  select * into v from public.forms
  where id = p_form and archived_at is null and project_id in (select private.project_ids_with('form.write')) for update;
  if v.id is null then raise exception 'form not found' using errcode = 'P0002'; end if;
  return v;
end $$;

-- Saves names and questions. p_edits is the draft's counter as the writer last saw it, 0 for "there is no draft".
-- Returns the new counter; still 0 when the questions are those already published.
create function private.save_form_draft(p_form uuid, p_name text, p_name_ar text, p_definition jsonb, p_edits int) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_form  public.forms := private.form_to_write(p_form);
  v_draft public.form_versions;
  v_last  public.form_versions;
begin
  select * into v_draft from public.form_versions where form_id = v_form.id and published_at is null;
  if coalesce(v_draft.edits, 0) <> p_edits then
    raise exception 'draft changed since it was opened' using errcode = '55000';
  end if;
  if (v_form.name, v_form.name_ar) is distinct from (p_name, p_name_ar) then
    update public.forms set name = p_name, name_ar = p_name_ar where id = v_form.id;
  end if;
  if v_draft.id is not null then
    update public.form_versions set definition = p_definition, edits = p_edits + 1 where id = v_draft.id;
    return p_edits + 1;
  end if;
  select * into v_last from public.form_versions where form_id = v_form.id order by version desc limit 1;
  if v_last.definition = p_definition then return 0; end if;
  insert into public.form_versions (organization_id, project_id, form_id, version, definition)
  values (v_form.organization_id, v_form.project_id, v_form.id, coalesce(v_last.version, 0) + 1, p_definition);
  return 1;
end $$;
create function public.save_form_draft(p_form uuid, p_name text, p_name_ar text, p_definition jsonb, p_edits int) returns int
language sql security invoker set search_path = '' as $$
  select private.save_form_draft(p_form, p_name, p_name_ar, p_definition, p_edits) $$;

-- Freezes the draft the writer has seen. Returns its version number.
create function private.publish_form(p_form uuid, p_edits int) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_form    public.forms := private.form_to_write(p_form);
  v_version int;
begin
  update public.form_versions
  set published_at = clock_timestamp(), published_by = auth.uid(), name = v_form.name, name_ar = v_form.name_ar
  where form_id = v_form.id and published_at is null and edits = p_edits
  returning version into v_version;
  if v_version is null then raise exception 'draft changed since it was opened' using errcode = '55000'; end if;
  return v_version;
end $$;
create function public.publish_form(p_form uuid, p_edits int) returns int
language sql security invoker set search_path = '' as $$ select private.publish_form(p_form, p_edits) $$;

-- ---------------------------------------------------------------- row level security

alter table public.forms         enable row level security;
alter table public.form_versions enable row level security;

create policy select_version on public.form_versions for select to authenticated
  using (project_id in (select private.project_ids_with('form.write'))
         or (published_at is not null and project_id in (select private.project_ids_with('submission.create'))));

-- Collectors learn of a form when it is published. The versions asked for here are filtered by the rule above.
create policy select_form on public.forms for select to authenticated
  using (project_id in (select private.project_ids_with('form.write'))
         or (project_id in (select private.project_ids_with('submission.create'))
             and id in (select v.form_id from public.form_versions v where v.published_at is not null)));
create policy insert_form on public.forms for insert to authenticated
  with check (project_id in (select private.project_ids_with('form.write')) and created_by = (select auth.uid()));
create policy update_form on public.forms for update to authenticated
  using (project_id in (select private.project_ids_with('form.write')))
  with check (project_id in (select private.project_ids_with('form.write')));

-- ---------------------------------------------------------------- grants
-- Names and questions change only through the functions above. Forms are archived, not deleted.

grant select on public.forms, public.form_versions to authenticated;
grant insert (organization_id, project_id, name, name_ar, created_by), update (archived_at) on public.forms to authenticated;
grant execute on function
  private.save_form_draft(uuid, text, text, jsonb, int), public.save_form_draft(uuid, text, text, jsonb, int),
  private.publish_form(uuid, int), public.publish_form(uuid, int) to authenticated;
