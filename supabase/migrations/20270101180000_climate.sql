-- Module 7 · Climate values: sources, datasets, methods, areas and observations with their provenance.
--
-- "Every value has a source, geography, period and method" is enforced here with NOT NULL foreign keys:
-- an observation without provenance cannot be stored, so it cannot be displayed.

-- The worker that fetches climate data has a role of its own. It cannot sign in until an administrator
-- gives it a password, and it can read no project, member or answer.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'climact_worker') then
    create role climact_worker nologin;
  end if;
end $$;
grant usage on schema private to climact_worker;

create schema if not exists climate;
alter default privileges in schema climate revoke all on tables from anon, authenticated;

create table climate.sources (
  id           text primary key check (id ~ '^[a-z0-9_]+$'),
  name         text not null,
  provider     text not null,
  homepage_url text not null,
  licence      text not null,
  licence_url  text not null,
  attribution  text not null   -- exact credit line shown wherever values are displayed or exported
);

create table climate.datasets (
  id                  uuid primary key default gen_random_uuid(),
  source_id           text not null references climate.sources (id),
  code                text not null,
  version             text not null,
  name                text not null,
  -- shown to readers: a model output is never presented as a field measurement
  data_kind           text not null check (data_kind in ('observed', 'modelled', 'estimated')),
  spatial_resolution  text not null,
  temporal_resolution text not null,
  coverage_start      date not null,
  citation            text not null,
  doi                 text,
  retired_on          date,
  superseded_by       uuid references climate.datasets (id),
  unique (source_id, code, version)
);

create table climate.methodologies (
  id             uuid primary key default gen_random_uuid(),
  code           text not null,
  version        text not null,
  name           text not null,
  name_ar        text not null,
  description    text not null,
  description_ar text not null,
  reference_url  text,
  unique (code, version)
);

create table climate.indicators (
  id          text primary key check (id ~ '^[a-z0-9_]+$'),
  name        text not null,
  name_ar     text not null,
  unit        text not null,
  valid_min   double precision not null,  -- physical plausibility; also catches fill values such as -999
  valid_max   double precision not null,
  check (valid_min < valid_max)
);

-- Shared areas (administrative units) have no organization. Site areas belong to one project.
create table climate.areas (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('admin', 'site')),
  admin_level      smallint check (admin_level between 0 and 3),
  pcode            text,
  name             text not null,
  name_ar          text,
  parent_id        uuid references climate.areas (id),
  geom             extensions.geometry(Geometry, 4326) not null check (extensions.st_isvalid(geom)),
  boundary_source  text not null,
  boundary_version text not null,
  organization_id  uuid,
  project_id       uuid,
  site_id          uuid,
  created_at       timestamptz not null default now(),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, site_id) references public.sites (project_id, id) on delete cascade,
  check (case kind
    when 'admin' then admin_level is not null and pcode is not null
                      and organization_id is null and project_id is null and site_id is null
    else organization_id is not null and project_id is not null and site_id is not null and pcode is null end)
);
create unique index on climate.areas (pcode, boundary_version) where kind = 'admin';
create index on climate.areas (project_id);
create index on climate.areas (site_id);
create index on climate.areas using gist (geom);

-- Every site gets an area. Moving a site creates a new area version, so values computed for the old
-- boundary keep pointing at the boundary they were computed for.
create function private.sync_site_area() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    update climate.areas set name = new.name, name_ar = new.name_ar where site_id = new.id;
    if extensions.st_orderingequals(old.geom, new.geom) then return null; end if;
  end if;
  insert into climate.areas (kind, name, name_ar, geom, boundary_source, boundary_version, organization_id, project_id, site_id)
  values ('site', new.name, new.name_ar, new.geom, 'organization',
          (select count(*) + 1 from climate.areas where site_id = new.id)::text,
          new.organization_id, new.project_id, new.id);
  return null;
end $$;
create unique index on climate.areas (site_id, boundary_version) where kind = 'site';
create trigger site_area after insert or update of geom, name, name_ar on public.sites
  for each row execute function private.sync_site_area();

insert into climate.areas (kind, name, name_ar, geom, boundary_source, boundary_version, organization_id, project_id, site_id)
select 'site', name, name_ar, geom, 'organization', '1', organization_id, project_id, id from public.sites;

create table climate.ingestion_runs (
  id               uuid primary key default gen_random_uuid(),
  dataset_id       uuid not null references climate.datasets (id),
  status           text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  source_uri       text not null,                -- what was requested, credentials removed
  request          jsonb not null default '{}',
  payload_sha256   text,                         -- fingerprint of what the provider returned
  provider_version text,                         -- version string reported by the provider
  software_version text not null,                -- commit of the connector that processed it
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  error            text,
  check (status <> 'succeeded' or (payload_sha256 is not null and finished_at is not null))
);
create index on climate.ingestion_runs (dataset_id, started_at desc);

create table climate.observations (
  id               bigint generated always as identity primary key,
  indicator_id     text   not null references climate.indicators (id),
  dataset_id       uuid   not null references climate.datasets (id),        -- source
  area_id          uuid   not null references climate.areas (id) on delete cascade,  -- geographic reference
  period_start     date   not null,                                         -- observation period
  period_end       date   not null,
  methodology_id   uuid   not null references climate.methodologies (id),   -- methodology
  ingestion_run_id uuid   not null references climate.ingestion_runs (id),
  value            double precision,
  missing_reason   text check (missing_reason in ('provider_fill_value', 'insufficient_coverage', 'normal_too_low', 'cloud')),
  coverage         real check (coverage between 0 and 1),  -- share of the area with valid pixels
  finality         text not null check (finality in ('near_real_time', 'preliminary', 'final')),
  project_id       uuid,                                   -- copied from the area; null = shared
  retrieved_at     timestamptz not null default now(),
  superseded_at    timestamptz,
  check (period_end >= period_start),
  check ((value is null) = (missing_reason is not null)),  -- a gap is recorded as a gap, never as a number
  check (value is null or value not in ('NaN', 'Infinity', '-Infinity'))
);
-- One current value per area/indicator/dataset/method/period. Earlier values stay, marked superseded,
-- so a report that quoted a preliminary figure can still show exactly what it quoted.
create unique index on climate.observations (area_id, indicator_id, dataset_id, methodology_id, period_start, period_end)
  where superseded_at is null;
create index on climate.observations (project_id) where project_id is not null;

create function climate.check_observation() returns trigger
language plpgsql set search_path = '' as $$
declare v_ind climate.indicators; v_run climate.ingestion_runs;
begin
  if tg_op = 'UPDATE' then
    if old.superseded_at is not null or new.superseded_at is null
       or to_jsonb(new) - 'superseded_at' <> to_jsonb(old) - 'superseded_at' then
      raise exception 'observations are immutable; insert a new value and supersede this one' using errcode = '42501';
    end if;
    return new;
  end if;
  select * into v_ind from climate.indicators where id = new.indicator_id;
  if new.value is not null and new.value not between v_ind.valid_min and v_ind.valid_max then
    raise exception 'value % is outside the plausible range of %', new.value, new.indicator_id using errcode = '23514';
  end if;
  select * into v_run from climate.ingestion_runs where id = new.ingestion_run_id;
  if v_run.dataset_id <> new.dataset_id then
    raise exception 'ingestion run belongs to another dataset' using errcode = '23514';
  end if;
  select project_id into new.project_id from climate.areas where id = new.area_id;
  return new;
end $$;
create trigger check_observation before insert or update on climate.observations
  for each row execute function climate.check_observation();

-- The only read path for the UI, exports and the AI tools: value and provenance always travel together.
create view climate.observation_details with (security_invoker = true) as
select o.id, o.area_id, o.project_id, o.period_start, o.period_end, o.value, i.unit, o.missing_reason, o.coverage,
       o.finality, o.retrieved_at, o.superseded_at, r.provider_version,
       i.id as indicator_id, i.name as indicator_name, i.name_ar as indicator_name_ar,
       a.site_id, a.name as area_name, a.name_ar as area_name_ar, a.kind as area_kind, a.pcode, a.boundary_source, a.boundary_version,
       s.id as source_id, s.name as source_name, s.provider, s.homepage_url, s.licence, s.licence_url, s.attribution,
       d.name as dataset_name, d.data_kind, d.version as dataset_version, d.citation, d.doi, d.spatial_resolution,
       m.name as methodology_name, m.name_ar as methodology_name_ar, m.version as methodology_version,
       m.description as methodology_description, m.description_ar as methodology_description_ar, m.reference_url
from climate.observations o
join climate.indicators i    on i.id = o.indicator_id
join climate.areas a         on a.id = o.area_id
join climate.datasets d      on d.id = o.dataset_id
join climate.sources s       on s.id = d.source_id
join climate.methodologies m on m.id = o.methodology_id
join climate.ingestion_runs r on r.id = o.ingestion_run_id;

-- ---------------------------------------------------------------- row level security

alter table climate.sources        enable row level security;
alter table climate.datasets       enable row level security;
alter table climate.methodologies  enable row level security;
alter table climate.indicators     enable row level security;
alter table climate.areas          enable row level security;
alter table climate.ingestion_runs enable row level security;
alter table climate.observations   enable row level security;

create policy read_all on climate.sources       for select to authenticated using (true);
create policy read_all on climate.datasets      for select to authenticated using (true);
create policy read_all on climate.methodologies for select to authenticated using (true);
create policy read_all on climate.indicators    for select to authenticated using (true);
create policy read_area on climate.areas for select to authenticated
  using (kind = 'admin' or site_id in (select id from public.sites));  -- inherits site sensitivity
create policy read_observation on climate.observations for select to authenticated
  using (project_id is null
         or (project_id in (select private.project_ids_with('project.read'))
             and area_id in (select id from climate.areas)));  -- inherits site sensitivity


-- Only the version the provider reported is readable, see the grant below: requests name grid cells near sites.
create policy read_version on climate.ingestion_runs for select to authenticated using (true);

create policy worker on climate.areas          for select to climact_worker using (true);
create policy worker on climate.sources        for select to climact_worker using (true);
create policy worker on climate.datasets       for select to climact_worker using (true);
create policy worker on climate.methodologies  for select to climact_worker using (true);
create policy worker on climate.indicators     for select to climact_worker using (true);
create policy worker on climate.ingestion_runs for all to climact_worker using (true) with check (true);
create policy worker on climate.observations   for all to climact_worker using (true) with check (true);

grant usage on schema climate to authenticated, climact_worker;
grant select on climate.sources, climate.datasets, climate.methodologies, climate.indicators, climate.areas,
  climate.observations, climate.observation_details to authenticated;
grant select (id, provider_version) on climate.ingestion_runs to authenticated;
grant select on all tables in schema climate to climact_worker;
grant insert on climate.ingestion_runs, climate.observations to climact_worker;
grant update on climate.ingestion_runs to climact_worker;
grant update (superseded_at) on climate.observations to climact_worker;
grant execute on function climate.check_observation() to climact_worker;

-- ---------------------------------------------------------------- what the site and the worker use

-- The Data API shows the schema "public" only. Current values at the present outline of each site.
create view public.climate_values with (security_invoker = true) as
select v.* from climate.observation_details v
where v.superseded_at is null and v.area_kind = 'site'
  and not exists (select 1 from climate.areas newer
                  join climate.areas mine on mine.id = v.area_id
                  where newer.site_id = mine.site_id and newer.boundary_version::int > mine.boundary_version::int);
revoke all on public.climate_values from anon, authenticated;
grant select on public.climate_values to authenticated;

-- The places to compute values for, without their names or whom they belong to.
create function private.climate_targets() returns table (area_id uuid, shape text)
language sql stable security definer set search_path = '' as $$
  select distinct on (a.site_id) a.id, extensions.st_asgeojson(a.geom, 7)
  from climate.areas a
  join public.sites s on s.id = a.site_id and s.archived_at is null
  join public.projects p on p.id = a.project_id and p.status <> 'archived'
  join public.organizations o on o.id = a.organization_id and o.status = 'active'
  where a.kind = 'site'
  order by a.site_id, a.boundary_version::int desc
$$;
revoke all on function private.climate_targets() from public;
grant execute on function private.climate_targets() to climact_worker;

-- ---------------------------------------------------------------- first sources, datasets, methods and indicators

insert into climate.sources (id, name, provider, homepage_url, licence, licence_url, attribution) values
  ('chirps', 'CHIRPS v3', 'Climate Hazards Center, UC Santa Barbara', 'https://www.chc.ucsb.edu/data/chirps3',
   'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/', 'Climate Hazards Center, CHIRPS3, CC BY 4.0'),
  ('nasa_power', 'NASA POWER', 'NASA Langley Research Center', 'https://power.larc.nasa.gov/',
   'Open data, with acknowledgement', 'https://power.larc.nasa.gov/docs/referencing/',
   'NASA Langley Research Center, POWER Project, funded through the NASA Earth Science Division');

insert into climate.datasets (source_id, code, version, name, data_kind, spatial_resolution, temporal_resolution, coverage_start, citation, doi) values
  ('chirps', 'monthly', '3.0', 'CHIRPS v3.0 monthly rainfall, final', 'estimated', '0.05°', 'monthly', '1981-01-01',
   'Climate Hazards Center: CHIRPS3 Data Repository (2025)', '10.15780/G2JQ0P'),
  ('nasa_power', 'daily', 'daily', 'NASA POWER daily meteorology', 'modelled', '0.5° × 0.625°', 'daily', '1981-01-01',
   'NASA Langley Research Center, POWER Project, daily data', null);

insert into climate.indicators (id, name, name_ar, unit, valid_min, valid_max) values
  ('rainfall', 'Rainfall', 'الأمطار', 'mm', 0, 3000),
  ('rainfall_normal', 'Normal rainfall', 'المعدل الطبيعي للأمطار', 'mm', 0, 3000),
  ('rainfall_percent', 'Rainfall compared with normal', 'الأمطار مقارنة بالمعدل الطبيعي', '%', 0, 10000),
  ('temperature_mean', 'Mean temperature', 'متوسط درجة الحرارة', '°C', -60, 60),
  ('temperature_max', 'Mean daily maximum temperature', 'متوسط درجة الحرارة العظمى اليومية', '°C', -60, 65),
  ('temperature_min', 'Mean daily minimum temperature', 'متوسط درجة الحرارة الصغرى اليومية', '°C', -60, 60);

insert into climate.methodologies (code, version, name, name_ar, description, description_ar) values
  ('rain_area_mean', '1', 'Monthly total, area-weighted mean of grid cells', 'المجموع الشهري، متوسط خلايا الشبكة مرجحاً بالمساحة',
   'The monthly total of the grid cell in which a point lies. For an area, the mean of all cells it touches, each weighted by the part of the area inside it. Not given if cells with data cover less than 80% of the area.',
   'المجموع الشهري لخلية الشبكة التي تقع فيها النقطة. وللمساحة، متوسط كل الخلايا التي تمسها، وتُرجَّح كل خلية بجزء المساحة الواقع فيها. ولا تُعطى القيمة إذا غطت الخلايا التي فيها بيانات أقل من 80% من المساحة.'),
  ('rain_normal_1991_2020', '1', 'Mean of the same calendar month, 1991–2020', 'متوسط الشهر نفسه للأعوام 1991–2020',
   'The mean of the thirty monthly totals of this calendar month from 1991 to 2020, from the same source and for the same area. Not given unless all thirty are there.',
   'متوسط المجاميع الشهرية الثلاثين لهذا الشهر من 1991 إلى 2020، من المصدر نفسه وللمساحة نفسها. ولا يُعطى إلا بوجود الأعوام الثلاثين كلها.'),
  ('rain_percent_1991_2020', '1', 'Monthly total divided by the 1991–2020 mean', 'المجموع الشهري مقسوماً على متوسط 1991–2020',
   'The monthly total as a percentage of the 1991–2020 mean of the same month. Not given where that mean is under 5 mm, because the percentage is then meaningless.',
   'المجموع الشهري كنسبة مئوية من متوسط الشهر نفسه للأعوام 1991–2020. ولا تُعطى النسبة إذا كان ذلك المتوسط أقل من 5 ملم، لأنها تكون عندئذ بلا معنى.'),
  ('cell_month_mean', '1', 'Monthly mean of daily values of one grid cell', 'المتوسط الشهري للقيم اليومية لخلية شبكة واحدة',
   'The mean of the daily values of the month in the grid cell in which the centre of the site lies. Days follow local solar time. Not given if any day is missing.',
   'متوسط القيم اليومية للشهر في خلية الشبكة التي يقع فيها مركز الموقع. والأيام بحسب التوقيت الشمسي المحلي. ولا يُعطى إذا نقص أي يوم.');
