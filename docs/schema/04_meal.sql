-- CLIMACT schema design · 04 MEAL: results framework, indicators, targets, measurements, evidence
-- Status: DESIGN DRAFT (Module 5). Depends on 01-03.
-- Greenhouse-gas quantification is deliberately absent: see docs/01, open question Q3.

create table public.results (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  parent_id       uuid,
  level           text not null check (level in ('impact', 'outcome', 'output')),
  code            text not null,
  statement       text not null,
  statement_ar    text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, id),
  unique (project_id, code),
  check (parent_id <> id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, parent_id) references public.results (project_id, id)
);
create index on public.results (organization_id);

create table public.project_indicators (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null,
  project_id             uuid not null,
  result_id              uuid not null,
  code                   text not null,
  name                   text not null,
  name_ar                text,
  definition             text not null check (length(trim(definition)) > 0),
  unit                   text not null,
  kind                   text not null check (kind in ('number', 'percentage')),
  direction              text not null check (direction in ('increase', 'decrease')),
  aggregation            text not null check (aggregation in ('sum', 'average', 'latest')),
  frequency              text not null check (frequency in ('monthly', 'quarterly', 'semiannual', 'annual', 'once')),
  means_of_verification  text not null check (length(trim(means_of_verification)) > 0),
  disaggregation_keys    text[] not null default '{}',
  baseline_value         numeric,
  baseline_date          date,
  baseline_source        text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (project_id, id),
  unique (project_id, code),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, result_id) references public.results (project_id, id),
  check (kind <> 'percentage' or aggregation <> 'sum'),
  check (num_nonnulls(baseline_value, baseline_date, baseline_source) in (0, 3))  -- a baseline needs a date and a source
);
create index on public.project_indicators (organization_id);
create index on public.project_indicators (project_id, result_id);

create table public.indicator_targets (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  indicator_id    uuid not null,
  period_start    date not null,
  period_end      date not null,
  value           numeric not null,
  created_at      timestamptz not null default now(),
  unique (indicator_id, period_start, period_end),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, indicator_id) references public.project_indicators (project_id, id) on delete cascade,
  check (period_end >= period_start)
);
create index on public.indicator_targets (organization_id);

create table public.measurements (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  indicator_id    uuid not null,
  site_id         uuid,
  period_start    date not null,
  period_end      date not null,
  value           numeric not null,
  numerator       numeric,
  denominator     numeric check (denominator > 0),
  disaggregation  jsonb not null default '{}' check (jsonb_typeof(disaggregation) = 'object'),
  method_note     text not null check (length(trim(method_note)) > 0),
  status          text not null default 'draft' check (status in ('draft', 'verified')),
  supersedes_id   uuid,       -- verified figures are corrected by a new row, never edited
  entered_by      uuid references auth.users (id) on delete set null,
  verified_by     uuid references auth.users (id) on delete set null,
  verified_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, id),
  unique (supersedes_id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, indicator_id)  references public.project_indicators (project_id, id),
  foreign key (project_id, site_id)       references public.sites (project_id, id),
  foreign key (project_id, supersedes_id) references public.measurements (project_id, id),
  check (period_end >= period_start),
  check ((numerator is null) = (denominator is null)),
  check (numerator is null or abs(value - 100 * numerator / denominator) < 0.01),
  check ((status = 'verified') = (verified_at is not null))
);
create index on public.measurements (project_id, indicator_id, period_start);
create index on public.measurements (organization_id);

-- What a figure rests on. Exactly one kind of evidence per row.
create table public.measurement_evidence (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id      uuid not null,
  measurement_id  uuid not null,
  submission_id   uuid,
  document_id     uuid,
  note            text,
  created_at      timestamptz not null default now(),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, measurement_id) references public.measurements (project_id, id) on delete cascade,
  foreign key (project_id, submission_id)  references public.submissions (project_id, id),
  foreign key (project_id, document_id)    references public.documents (project_id, id),
  constraint one_kind_of_evidence check (num_nonnulls(submission_id, document_id) = 1)
);
create index on public.measurement_evidence (project_id, measurement_id);
create index on public.measurement_evidence (organization_id);

-- ---------------------------------------------------------------- rules

create function private.lock_verified_measurement() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  if tg_table_name = 'measurements' then
    if tg_op = 'UPDATE' and to_jsonb(old) - array['entered_by', 'verified_by'] = to_jsonb(new) - array['entered_by', 'verified_by'] then
      return new;  -- account deletion only
    end if;
    v_status := old.status;
  else
    select status into v_status from public.measurements
    where id = case when tg_op = 'DELETE' then old.measurement_id else new.measurement_id end;
  end if;
  -- A cascade from deleting the whole project is allowed; the project row is already gone then.
  if v_status = 'verified'
     and (tg_op <> 'DELETE' or exists (select 1 from public.projects where id = old.project_id)) then
    raise exception 'a verified measurement and its evidence cannot be changed' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger lock_verified before update or delete on public.measurements
  for each row execute function private.lock_verified_measurement();
create trigger lock_verified before insert or update or delete on public.measurement_evidence
  for each row execute function private.lock_verified_measurement();

create function private.verify_measurement(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.measurements;
begin
  select * into v from public.measurements
  where id = p_id and project_id in (select private.project_ids_with('measurement.verify')) for update;
  if v.id is null then raise exception 'measurement not found' using errcode = 'P0002'; end if;
  if v.entered_by = auth.uid()
     and (select require_independent_review from public.projects where id = v.project_id) then
    raise exception 'people cannot verify a figure they entered' using errcode = '42501'; end if;
  if not exists (select 1 from public.measurement_evidence where measurement_id = p_id) then
    raise exception 'evidence is required before verification' using errcode = '23514'; end if;
  if exists (select 1 from public.measurement_evidence e join public.submissions s on s.id = e.submission_id
             where e.measurement_id = p_id and s.status <> 'approved') then
    raise exception 'every linked submission must be approved first' using errcode = '23514'; end if;
  update public.measurements set status = 'verified', verified_by = auth.uid(), verified_at = now() where id = p_id;
end $$;
create function public.verify_measurement(p_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.verify_measurement(p_id) $$;

create trigger touch before update on public.results            for each row execute function private.touch_updated_at();
create trigger touch before update on public.project_indicators for each row execute function private.touch_updated_at();
create trigger touch before update on public.measurements       for each row execute function private.touch_updated_at();
create trigger audit after insert or update or delete on public.project_indicators
  for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.indicator_targets
  for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.measurements
  for each row execute function private.audit_row();

-- ---------------------------------------------------------------- row level security

alter table public.results              enable row level security;
alter table public.project_indicators   enable row level security;
alter table public.indicator_targets    enable row level security;
alter table public.measurements         enable row level security;
alter table public.measurement_evidence enable row level security;

create policy select_result on public.results for select to authenticated
  using (project_id in (select private.project_ids_with('project.read')));
create policy write_result on public.results for all to authenticated
  using (project_id in (select private.project_ids_with('framework.write')))
  with check (project_id in (select private.project_ids_with('framework.write')));
create policy select_indicator on public.project_indicators for select to authenticated
  using (project_id in (select private.project_ids_with('project.read')));
create policy write_indicator on public.project_indicators for all to authenticated
  using (project_id in (select private.project_ids_with('framework.write')))
  with check (project_id in (select private.project_ids_with('framework.write')));
create policy select_target on public.indicator_targets for select to authenticated
  using (project_id in (select private.project_ids_with('project.read')));
create policy write_target on public.indicator_targets for all to authenticated
  using (project_id in (select private.project_ids_with('framework.write')))
  with check (project_id in (select private.project_ids_with('framework.write')));

-- Viewers and donors only ever see verified figures.
create policy select_measurement on public.measurements for select to authenticated
  using ((status = 'verified' and project_id in (select private.project_ids_with('project.read')))
         or project_id in (select private.project_ids_with('measurement.write')));
create policy insert_measurement on public.measurements for insert to authenticated
  with check (project_id in (select private.project_ids_with('measurement.write'))
              and entered_by = (select auth.uid()) and status = 'draft');
create policy update_measurement on public.measurements for update to authenticated
  using (project_id in (select private.project_ids_with('measurement.write')))
  with check (project_id in (select private.project_ids_with('measurement.write')));
create policy delete_measurement on public.measurements for delete to authenticated
  using (project_id in (select private.project_ids_with('measurement.write')) and status = 'draft');

create policy select_evidence on public.measurement_evidence for select to authenticated
  using (project_id in (select private.project_ids_with('measurement.write')));
create policy insert_evidence on public.measurement_evidence for insert to authenticated
  with check (project_id in (select private.project_ids_with('measurement.write')));
create policy delete_evidence on public.measurement_evidence for delete to authenticated
  using (project_id in (select private.project_ids_with('measurement.write')));

grant select, insert, delete on public.results, public.project_indicators, public.indicator_targets,
  public.measurements, public.measurement_evidence to authenticated;
grant update (parent_id, level, code, statement, statement_ar) on public.results to authenticated;
grant update (result_id, code, name, name_ar, definition, unit, kind, direction, aggregation, frequency, means_of_verification,
              disaggregation_keys, baseline_value, baseline_date, baseline_source) on public.project_indicators to authenticated;
grant update (value) on public.indicator_targets to authenticated;
grant update (site_id, period_start, period_end, value, numerator, denominator, disaggregation, method_note)
  on public.measurements to authenticated;  -- status changes only through verify_measurement()
grant execute on function private.verify_measurement(uuid), public.verify_measurement(uuid) to authenticated;
