-- CLIMACT schema design · 05 Climate intelligence, what is still to come
-- Status: DESIGN DRAFT. The tables themselves are in supabase/migrations/20270101180000_climate.sql.

-- ---------------------------------------------------------------- climate values as evidence for a measurement

alter table public.measurement_evidence add column observation_id bigint references climate.observations (id);
alter table public.measurement_evidence drop constraint one_kind_of_evidence;
alter table public.measurement_evidence add constraint one_kind_of_evidence
  check (num_nonnulls(submission_id, document_id, observation_id) = 1);
drop policy insert_evidence on public.measurement_evidence;
create policy insert_evidence on public.measurement_evidence for insert to authenticated
  with check (project_id in (select private.project_ids_with('measurement.write'))
              and (observation_id is null or observation_id in (select id from climate.observations
                                                               where project_id is null or project_id = measurement_evidence.project_id)));
