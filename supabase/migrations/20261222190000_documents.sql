-- Module 2 · Documents of a project. The row decides who may reach the file: storage rules only ask for the row.

insert into private.project_role_permissions (role, permission) values
  ('manager', 'document.write'), ('meal_officer', 'document.write');
insert into private.org_role_permissions (role, permission) values
  ('owner', 'document.write'), ('admin', 'document.write');

create table public.documents (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  name            text not null check (length(trim(name)) between 1 and 255),
  restricted      boolean not null default false,  -- only for those who may add documents
  -- Worked out here, so a row can never point at another project's file.
  storage_path    text not null unique generated always as
                  (organization_id::text || '/' || project_id::text || '/' || id::text) stored,
  uploaded_by     uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  -- Taken from the stored file once it has arrived, never from the browser.
  uploaded_at     timestamptz,
  size_bytes      bigint check (size_bytes > 0),
  mime_type       text,
  unique (project_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  check ((uploaded_at is null) = (size_bytes is null) and (uploaded_at is null) = (mime_type is null))
);
create index on public.documents (organization_id);

-- An announced upload is not yet a document, so the log starts when the file has arrived.
create trigger audit after update or delete on public.documents for each row execute function private.audit_row();

-- ---------------------------------------------------------------- row level security

alter table public.documents enable row level security;

create policy select_document on public.documents for select to authenticated
  using (project_id in (select private.project_ids_with('project.read'))
         and (uploaded_at is not null or uploaded_by = (select auth.uid()))
         and (not restricted or project_id in (select private.project_ids_with('document.write'))));
create policy insert_document on public.documents for insert to authenticated
  with check (project_id in (select private.project_ids_with('document.write')) and uploaded_by = (select auth.uid()));
create policy update_document on public.documents for update to authenticated
  using (project_id in (select private.project_ids_with('document.write')))
  with check (project_id in (select private.project_ids_with('document.write')));
create policy delete_document on public.documents for delete to authenticated
  using (project_id in (select private.project_ids_with('document.write')));

-- The file has arrived: its size and type are read from storage.
create function private.finish_document(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  update public.documents d
  set uploaded_at = clock_timestamp(), size_bytes = (o.metadata ->> 'size')::bigint, mime_type = o.metadata ->> 'mimetype'
  from storage.objects o
  where d.id = p_id and d.uploaded_by = (select auth.uid()) and d.uploaded_at is null
    and d.project_id in (select private.project_ids_with('document.write'))
    and o.bucket_id = 'documents' and o.name = d.storage_path
  returning d.name into v_name;
  if v_name is null then raise exception 'document not found' using errcode = 'P0002'; end if;
  return v_name;
end $$;
create function public.finish_document(p_id uuid) returns text
language sql security invoker set search_path = '' as $$ select private.finish_document(p_id) $$;

-- ---------------------------------------------------------------- grants

grant select, delete on public.documents to authenticated;
grant insert (organization_id, project_id, name, restricted, uploaded_by) on public.documents to authenticated;
grant update (restricted) on public.documents to authenticated;
grant execute on function private.finish_document(uuid), public.finish_document(uuid) to authenticated;

-- ---------------------------------------------------------------- the files
-- Private: files open only through addresses that are signed for one person and end after a minute.
-- The list of types is repeated in apps/web/src/lib/document-rules.ts; a test compares them.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('documents', 'documents', false, 26214400, array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'text/csv',
  'text/plain',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'application/geo+json',
  'application/vnd.google-earth.kml+xml'
]);

-- The rows asked for here are themselves filtered by the rules above. There is no rule for changing a file.
create policy documents_read on storage.objects for select to authenticated
  using (bucket_id = 'documents' and name in (select d.storage_path from public.documents d));
create policy documents_add on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and name in (
    select d.storage_path from public.documents d
    where d.uploaded_by = (select auth.uid()) and d.uploaded_at is null
      and d.project_id in (select private.project_ids_with('document.write'))));
create policy documents_remove on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and name in (
    select d.storage_path from public.documents d
    where d.project_id in (select private.project_ids_with('document.write'))));
