-- Module 3 · Answers brought in from a file.

-- The name of the file. Empty for answers that were given in the form.
alter table public.submissions add column imported_from text check (length(trim(imported_from)) between 1 and 255);

-- The name of a file can tell about people too, so it stays out of the log.
drop trigger audit on public.submissions;
create trigger audit after update or delete on public.submissions
  for each row execute function private.audit_row('answers', 'review_note', 'imported_from');

-- Stores up to 200 rows, all or none, and returns how many were new. Each row's id is worked out from its content, so
-- the same file sent again stores nothing twice. For those who read all answers: the file shows what others collected.
create function private.import_submissions(p_version uuid, p_file text, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_version public.form_versions;
  v_row     record;
  v_new     int := 0;
  v_start   timestamptz := clock_timestamp();
begin
  select * into v_version from public.form_versions
  where id = p_version and published_at is not null
    and project_id in (select private.project_ids_with('submission.create'))
    and project_id in (select private.project_ids_with('submission.read_all'));
  if v_version.id is null then raise exception 'form not available' using errcode = '42501'; end if;
  if nullif(trim(p_file), '') is null or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 200 then
    raise exception 'a file name and up to 200 rows are needed' using errcode = '22023'; end if;

  for v_row in select * from jsonb_to_recordset(p_rows) as r (id uuid, site uuid, collected_at timestamptz, answers jsonb) loop
    insert into public.submissions
      (id, organization_id, project_id, form_version_id, site_id, collected_by, collected_at, received_at, answers, imported_from)
    -- A microsecond apart, so every row keeps its place in lists.
    values (v_row.id, v_version.organization_id, v_version.project_id, v_version.id, v_row.site, auth.uid(), v_row.collected_at,
      v_start + v_new * interval '1 microsecond', v_row.answers, trim(p_file))
    on conflict (id) do nothing;
    if found then
      v_new := v_new + 1;
    elsif not exists (select 1 from public.submissions where id = v_row.id and project_id = v_version.project_id) then
      raise exception 'form not available' using errcode = '42501';  -- does not tell that the id is someone else's
    end if;
  end loop;
  return v_new;
end $$;
create function public.import_submissions(p_version uuid, p_file text, p_rows jsonb) returns int
language sql security invoker set search_path = '' as $$ select private.import_submissions(p_version, p_file, p_rows) $$;

grant execute on function private.import_submissions(uuid, text, jsonb), public.import_submissions(uuid, text, jsonb) to authenticated;
