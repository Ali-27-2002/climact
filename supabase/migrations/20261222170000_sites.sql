-- Module 2 · Sites: where a project works, as one point or an area. Coordinates are WGS 84 longitude and latitude.

create table public.sites (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null,
  project_id           uuid not null,
  code                 text not null check (length(trim(code)) between 1 and 40),
  name                 text not null check (length(trim(name)) between 2 and 300),
  name_ar              text check (length(trim(name_ar)) between 2 and 300),
  geom                 extensions.geometry(Geometry, 4326) not null,
  location_sensitivity text not null default 'normal' check (location_sensitivity in ('normal', 'restricted')),
  archived_at          timestamptz,
  location_changed_at  timestamptz not null default now(),
  created_by           uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (project_id, id),
  unique (project_id, code),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  -- Named, because the site explains to people which one refused their shape.
  constraint sites_geom_type  check (extensions.st_geometrytype(geom) in ('ST_Point', 'ST_Polygon', 'ST_MultiPolygon')
                                     and not extensions.st_isempty(geom)),
  constraint sites_geom_valid check (extensions.st_isvalid(geom)),
  constraint sites_geom_range check (extensions.st_xmin(geom) >= -180 and extensions.st_xmax(geom) <= 180
                                     and extensions.st_ymin(geom) >= -90 and extensions.st_ymax(geom) <= 90),
  constraint sites_geom_size  check (extensions.st_npoints(geom) <= 5000)
);
create index on public.sites using gist (geom);
create index on public.sites (organization_id);

-- ---------------------------------------------------------------- triggers

-- The log leaves out coordinates, since they can endanger people. This tells that a site was moved, and when.
create function private.mark_site_moved() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.location_changed_at := case when old.geom::text = new.geom::text then old.location_changed_at else clock_timestamp() end;
  return new;
end $$;

create trigger moved before update on public.sites for each row execute function private.mark_site_moved();
create trigger touch before update on public.sites for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.sites
  for each row execute function private.audit_row('geom');

-- ---------------------------------------------------------------- row level security

alter table public.sites enable row level security;

-- Restricted locations are hidden from viewers (donors, partners).
create policy select_site on public.sites for select to authenticated
  using (project_id in (select private.project_ids_with('project.read'))
         and (location_sensitivity = 'normal'
              or project_id in (select private.project_ids_with('submission.create'))));
create policy insert_site on public.sites for insert to authenticated
  with check (project_id in (select private.project_ids_with('site.write')) and created_by = (select auth.uid()));
create policy update_site on public.sites for update to authenticated
  using (project_id in (select private.project_ids_with('site.write')))
  with check (project_id in (select private.project_ids_with('site.write')));

-- ---------------------------------------------------------------- grants
-- organization_id / project_id / id are never updatable. Sites are archived, not deleted: field data will point to them.

grant select on public.sites to authenticated;
grant insert (organization_id, project_id, code, name, name_ar, geom, location_sensitivity, created_by)
  on public.sites to authenticated;
grant update (code, name, name_ar, geom, location_sensitivity, archived_at) on public.sites to authenticated;
