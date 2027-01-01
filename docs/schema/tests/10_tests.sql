-- Behaviour and tenant-isolation tests for the design schema. Run after the shim and files 01-07.
-- Every check writes a row to test.results; a failing check does not stop the run.

create schema test;
create table test.results (n int generated always as identity, name text, ok boolean, detail text);
create table test.ids (k text primary key, v uuid not null default gen_random_uuid());
insert into test.ids (k) values
  ('ownerA'), ('adminA'), ('managerA'), ('mealA'), ('collectorA'), ('viewerA'), ('memberA'), ('ownerB'), ('newbie'),
  ('sub1'), ('sub2'), ('photo1'), ('photo2'), ('imp1'), ('imp2'), ('imp3');
create function test.id(p text) returns uuid language sql stable security definer as $$ select v from test.ids where k = p $$;

-- Run SQL as a signed-in user, exactly as the API does: role "authenticated" plus JWT claims.
create function test.run_as(p_user text, p_sql text, p_aal text default 'aal1') returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', case when p_user is null then '' else
    json_build_object('sub', test.id(p_user), 'role', 'authenticated', 'aal', p_aal)::text end, true);
  execute format('set local role %I', case when p_user is null then 'anon' else 'authenticated' end);
  begin
    execute p_sql into r;
  exception when others then
    reset role; perform set_config('request.jwt.claims', '', true);
    return 'ERROR ' || sqlstate || ' ' || sqlerrm;
  end;
  reset role; perform set_config('request.jwt.claims', '', true);
  return r;
end $$;
create function test.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as
  $$ insert into test.results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function test.eq(p_name text, p_user text, p_sql text, p_expected text) returns void language plpgsql as $$
declare r text := test.run_as(p_user, p_sql);
begin perform test.check(p_name, coalesce(r, '') = p_expected,  -- void functions yield NULL
                            format('got %s, expected %s', r, p_expected)); end $$;
create function test.denied(p_name text, p_user text, p_sql text, p_state text default '42501') returns void language plpgsql as $$
declare r text := test.run_as(p_user, p_sql);
begin perform test.check(p_name, r like 'ERROR ' || p_state || '%', coalesce(r, 'no error')); end $$;
grant usage on schema test to authenticated, anon;
grant execute on function test.id(text) to authenticated, anon;

-- ---------------------------------------------------------------- fixtures, created through the real entry points
insert into auth.users (id, email) select v, lower(k) || '@example.org' from test.ids
where k not in ('sub1', 'sub2', 'photo1', 'photo2', 'imp1', 'imp2', 'imp3');

select test.check('profile is created with the account', (select count(*) = 9 from public.profiles));

create table test.org_ids as select
  test.run_as('ownerA', $q$ select public.create_organization('Org A', 'org-a', 'ngo') $q$) as a,
  test.run_as('ownerB', $q$ select public.create_organization('Org B', 'org-b', 'ngo') $q$) as b;
create function test.org(p text) returns uuid language sql stable security definer as
  $$ select (case p when 'a' then a else b end)::uuid from test.org_ids $$;
grant execute on function test.org(text) to authenticated, anon;

insert into public.organization_members (organization_id, user_id, role) values
  (test.org('a'), test.id('adminA'), 'admin'), (test.org('a'), test.id('managerA'), 'member'),
  (test.org('a'), test.id('mealA'), 'member'), (test.org('a'), test.id('collectorA'), 'member'),
  (test.org('a'), test.id('viewerA'), 'guest'), (test.org('a'), test.id('memberA'), 'member');

select test.eq('owner is told they may change settings', 'ownerA', $q$ select count(*) from public.my_org_permissions(test.org('a')) p where p = 'org.update' $q$, '1');
select test.eq('member is not', 'memberA', $q$ select count(*) from public.my_org_permissions(test.org('a')) p where p = 'org.update' $q$, '0');
select test.eq('no permissions in another organization', 'ownerB', $q$ select count(*) from public.my_org_permissions(test.org('a')) $q$, '0');
select test.denied('anonymous cannot ask for permissions', null, $q$ select count(*) from public.my_org_permissions(test.org('a')) $q$);
update public.organizations set status = 'suspended' where slug = 'org-a';
select test.eq('suspension leaves only org.read', 'ownerA', $q$ select string_agg(p, ',') from public.my_org_permissions(test.org('a')) p $q$, 'org.read');
update public.organizations set status = 'active', require_mfa = true where slug = 'org-a';
select test.eq('so does a missing second factor', 'ownerA', $q$ select string_agg(p, ',') from public.my_org_permissions(test.org('a')) p $q$, 'org.read');
update public.organizations set require_mfa = false where slug = 'org-a';

-- someone with an authenticator app, signed in with the password only
insert into auth.mfa_factors (user_id, status) values (test.id('memberA'), 'unverified');
select test.eq('an unfinished setup changes nothing', 'memberA', 'select count(*) from public.organizations', '1');
update auth.mfa_factors set status = 'verified';
select test.eq('password alone shows no ' || t, 'memberA', format('select count(*) from public.%I', t), '0')
  from unnest(array['profiles', 'organizations', 'organization_members']) t;
select test.eq('password alone cannot leave an organization', 'memberA', $q$ with d as (delete from public.organization_members where user_id = auth.uid() returning 1) select count(*) from d $q$, '0');
select test.eq('password alone cannot rename the profile', 'memberA', $q$ with u as (update public.profiles set full_name = 'x' returning 1) select count(*) from u $q$, '0');
select test.check('with the second step everything is back', test.run_as('memberA', 'select count(*) from public.organizations', 'aal2') = '1');
select test.eq('others are not affected', 'ownerA', 'select count(*) from public.organizations', '1');
delete from auth.mfa_factors;

create table test.proj_ids as select
  test.run_as('ownerA', $q$ insert into public.projects (organization_id, code, name, created_by)
    values (test.org('a'), 'P1', 'Project one', auth.uid()) returning id $q$) as p1,
  test.run_as('adminA', $q$ insert into public.projects (organization_id, code, name, created_by)
    values (test.org('a'), 'P2', 'Project two', auth.uid()) returning id $q$) as p2,
  test.run_as('ownerB', $q$ insert into public.projects (organization_id, code, name, created_by)
    values (test.org('b'), 'P1', 'Project of B', auth.uid()) returning id $q$) as pb;
create function test.proj(p text) returns uuid language sql stable security definer as
  $$ select (case p when 'p1' then p1 when 'p2' then p2 else pb end)::uuid from test.proj_ids $$;
grant execute on function test.proj(text) to authenticated, anon;
select test.check('INSERT ... RETURNING works for a new project', p1 ~ '^[0-9a-f-]{36}$', p1) from test.proj_ids;

insert into public.project_members (organization_id, project_id, user_id, role) values
  (test.org('a'), test.proj('p1'), test.id('managerA'), 'manager'),
  (test.org('a'), test.proj('p1'), test.id('mealA'), 'meal_officer'),
  (test.org('a'), test.proj('p1'), test.id('collectorA'), 'collector'),
  (test.org('a'), test.proj('p1'), test.id('viewerA'), 'viewer');

-- projects and teams
select test.eq('manager may edit the project', 'managerA', $q$ select count(*) from public.my_project_permissions(test.proj('p1')) p where p in ('project.update', 'project.member.manage') $q$, '2');
select test.eq('collector may read and submit only', 'collectorA', $q$ select string_agg(p, ',' order by p) from public.my_project_permissions(test.proj('p1')) p $q$, 'project.read,submission.create');
select test.eq('no permissions in a project without a role', 'managerA', $q$ select count(*) from public.my_project_permissions(test.proj('p2')) $q$, '0');
select test.eq('nor in a project of another organization', 'ownerB', $q$ select count(*) from public.my_project_permissions(test.proj('p1')) $q$, '0');
select test.denied('anonymous cannot ask for project permissions', null, $q$ select count(*) from public.my_project_permissions(test.proj('p1')) $q$);
select test.eq('manager edits only the own project', 'managerA', $q$ with u as (update public.projects set funder = 'Donor' returning 1) select count(*) from u $q$, '1');
select test.eq(who || ' cannot edit the project', who, $q$ with u as (update public.projects set status = 'cancelled' returning 1) select count(*) from u $q$, '0')
  from unnest(array['mealA', 'collectorA', 'viewerA', 'memberA']) who;
select test.eq('another organization cannot edit it either', 'ownerB', $q$ with u as (update public.projects set status = 'cancelled' where organization_id = test.org('a') returning 1) select count(*) from u $q$, '0');
select test.denied('nobody switches off the independent review', 'ownerA', $q$ update public.projects set require_independent_review = false $q$);
select test.denied('not even while creating a project', 'ownerA', $q$ insert into public.projects (organization_id, code, name, created_by, require_independent_review) values (test.org('a'), 'P3', 'Project three', auth.uid(), false) $q$);
select test.denied('a project cannot be deleted', 'ownerA', $q$ delete from public.projects $q$);
select test.denied('a project cannot move to another organization', 'ownerA', $q$ update public.projects set organization_id = test.org('b') $q$);
select test.denied('nobody creates a project in another organization', 'ownerA', $q$ insert into public.projects (organization_id, code, name, created_by) values (test.org('b'), 'P9', 'Intruder', auth.uid()) $q$);
select test.denied('or in the name of someone else', 'ownerA', $q$ insert into public.projects (organization_id, code, name, created_by) values (test.org('a'), 'P9', 'Forged', test.id('adminA')) $q$);
select test.denied('a code is used once in an organization', 'ownerA', $q$ insert into public.projects (organization_id, code, name, created_by) values (test.org('a'), 'P1', 'Again', auth.uid()) $q$, '23505');
select test.denied('a project cannot end before it starts', 'ownerA', $q$ update public.projects set start_date = '2026-05-01', end_date = '2026-04-30' $q$, '23514');
select test.denied('an amount needs a currency', 'ownerA', $q$ update public.projects set budget_amount = 5 $q$, '23514');
select test.denied(who || ' cannot add people', who, $q$ insert into public.project_members (organization_id, project_id, user_id, role) values (test.org('a'), test.proj('p1'), test.id('memberA'), 'viewer') $q$)
  from unnest(array['mealA', 'collectorA', 'viewerA', 'memberA', 'ownerB']) who;
select test.denied('manager cannot add people to another project', 'managerA', $q$ insert into public.project_members (organization_id, project_id, user_id, role) values (test.org('a'), test.proj('p2'), auth.uid(), 'manager') $q$);
select test.denied('someone outside the organization cannot be added', 'managerA', $q$ insert into public.project_members (organization_id, project_id, user_id, role) values (test.org('a'), test.proj('p1'), test.id('ownerB'), 'viewer') $q$, '23503');
select test.eq('collector cannot promote self', 'collectorA', $q$ with u as (update public.project_members set role = 'manager' returning 1) select count(*) from u $q$, '0');
select test.eq('before being added, a member sees no project', 'memberA', 'select count(*) from public.projects', '0');
select test.eq('manager adds a member', 'managerA', $q$ with i as (insert into public.project_members (organization_id, project_id, user_id, role) values (test.org('a'), test.proj('p1'), test.id('memberA'), 'viewer') returning 1) select count(*) from i $q$, '1');
select test.eq('who then sees that project alone', 'memberA', 'select string_agg(code, chr(44)) from public.projects', 'P1');
update public.organization_members set status = 'suspended' where user_id = test.id('memberA');
select test.eq('but not while suspended', 'memberA', 'select count(*) from public.projects', '0');
update public.organization_members set status = 'active' where user_id = test.id('memberA');
delete from public.organization_members where user_id = test.id('memberA');
select test.check('leaving the organization ends the project role', not exists (select 1 from public.project_members where user_id = test.id('memberA')));
insert into public.organization_members (organization_id, user_id, role) values (test.org('a'), test.id('memberA'), 'member');
update public.projects set status = 'active' where id = test.proj('p1');
select test.eq('a status change is in the log', 'ownerA', $q$ select count(*) from public.audit_log where table_name = 'projects' and old_data ->> 'status' = 'draft' and new_data ->> 'status' = 'active' $q$, '1');
-- one of everything in project one
insert into public.sites (organization_id, project_id, code, name, geom, location_sensitivity) values
  (test.org('a'), test.proj('p1'), 'S1', 'Open site', extensions.st_geomfromtext('POINT(44.4 33.3)', 4326), 'normal'),
  (test.org('a'), test.proj('p1'), 'S2', 'Hidden site', extensions.st_geomfromtext('POINT(47.8 30.5)', 4326), 'restricted');
-- sites
create function test.site(p_code text, p_geojson text, p_level text default 'normal') returns text language sql as $f$
  select format($q$ with i as (insert into public.sites (organization_id, project_id, code, name, geom, location_sensitivity, created_by)
    values (test.org('a'), test.proj('p1'), %L, 'Site', %L, %L, auth.uid()) returning id) select count(*) from i $q$, p_code, p_geojson, p_level) $f$;
select test.eq('MEAL officer adds a restricted site from GeoJSON', 'mealA', test.site('S3', '{"type":"Point","coordinates":[44.1,33.1]}', 'restricted'), '1');
select test.eq('manager adds an area', 'managerA', test.site('S4', '{"type":"Polygon","coordinates":[[[44,33],[45,33],[45,34],[44,33]]]}'), '1');
select test.check('GeoJSON is stored as WGS 84', (select count(*) = 4 from public.sites where extensions.st_srid(geom) = 4326));
select test.eq('coordinates come back as GeoJSON', 'mealA', $q$ select to_jsonb(s) -> 'geom' ->> 'coordinates' from public.sites s where code = 'S3' $q$, '[44.1, 33.1]');
select test.eq('collector sees restricted sites', 'collectorA', 'select count(*) from public.sites', '4');
select test.eq('viewer does not', 'viewerA', $q$ select string_agg(code, ',' order by code) from public.sites $q$, 'S1,S4');
select test.denied(who || ' cannot add a site', who, test.site('S9', '{"type":"Point","coordinates":[44,33]}')) from unnest(array['collectorA', 'viewerA', 'memberA', 'ownerB']) who;
select test.eq(who || ' cannot change a site', who, $q$ with u as (update public.sites set location_sensitivity = 'normal' returning 1) select count(*) from u $q$, '0') from unnest(array['collectorA', 'viewerA', 'memberA', 'ownerB']) who;
select test.denied('a site cannot be deleted', 'ownerA', $q$ delete from public.sites $q$);
select test.denied('a site code is used once in a project', 'managerA', test.site('S1', '{"type":"Point","coordinates":[44,33]}'), '23505');
select test.check('refused: ' || c, test.run_as('managerA', test.site('S9', g)) like 'ERROR 23514%' || c || '%', test.run_as('managerA', test.site('S9', g)))
  from (values
    ('sites_geom_type', '{"type":"LineString","coordinates":[[44,33],[45,34]]}'),
    ('sites_geom_type', '{"type":"Polygon","coordinates":[]}'),
    ('sites_geom_valid', '{"type":"Polygon","coordinates":[[[44,33],[45,34],[45,33],[44,34],[44,33]]]}'),
    ('sites_geom_range', '{"type":"Point","coordinates":[33,144]}')) v(c, g);
select test.denied('refused: too many corners', 'managerA', $q$ insert into public.sites (organization_id, project_id, code, name, geom, created_by) values (test.org('a'), test.proj('p1'), 'S9', 'Big', extensions.st_buffer(extensions.st_setsrid(extensions.st_makepoint(44, 33), 4326), 1, 1500), auth.uid()) $q$, '23514');
select test.check('heights are refused', test.run_as('managerA', test.site('S9', '{"type":"Point","coordinates":[44,33,100]}')) like 'ERROR%');
update public.sites set name = 'Renamed' where code = 'S4';
select test.check('renaming is not moving', (select location_changed_at = created_at from public.sites where code = 'S4'));
select pg_sleep(0.01);
update public.sites set geom = extensions.st_setsrid(extensions.st_makepoint(44.2, 33.2), 4326) where code = 'S4';
select test.check('moving is noted', (select location_changed_at > created_at from public.sites where code = 'S4'));
select test.check('the log holds no coordinates', (select count(*) >= 6 and bool_and(coalesce(old_data ->> 'geom', '[redacted]') = '[redacted]' and coalesce(new_data ->> 'geom', '[redacted]') = '[redacted]') from public.audit_log where table_name = 'sites'));
delete from public.sites where code in ('S3', 'S4');
-- ---------------------------------------------------------------- work plan
create function test.activity(p_name text, p_more text default '') returns text language sql as $$
  select format('with i as (insert into public.activities (organization_id, project_id, name, created_by, status, completion, start_date, end_date) values (test.org(''a''), test.proj(''p1''), %L, auth.uid(), %s) returning 1) select count(*) from i',
    p_name, coalesce(nullif(p_more, ''), '''planned'', 0, null, null')) $$;
create function test.task(p_title text, p_assignee text, p_project text default 'p1') returns text language sql as $$
  select format('with i as (insert into public.tasks (organization_id, project_id, title, assignee_id, created_by) values (test.org(''a''), test.proj(%L), %L, test.id(%L), auth.uid()) returning 1) select count(*) from i',
    p_project, p_title, p_assignee) $$;
select test.eq('manager plans an activity', 'managerA', test.activity('Planting'), '1');
select test.eq('manager gives out a task', 'managerA', test.task('Visit S1', 'collectorA'), '1');
select test.denied(u || ' cannot plan', u, test.activity('Other')) from unnest(array['mealA', 'collectorA', 'viewerA', 'memberA', 'ownerB']) u;
select test.denied(u || ' cannot give out tasks', u, test.task('Other', 'collectorA')) from unnest(array['mealA', 'collectorA', 'viewerA', 'memberA', 'ownerB']) u;
select test.denied('nobody plans in someone else''s name', 'managerA', $q$ insert into public.tasks (organization_id, project_id, title, created_by) values (test.org('a'), test.proj('p1'), 'Other', test.id('adminA')) $q$);
select test.denied('a task goes only to people on the project', 'managerA', test.task('Other', 'memberA'), '23503');
select test.denied('an activity cannot end before it starts', 'managerA', test.activity('Other', '''planned'', 0, ''2026-05-02'', ''2026-05-01'''), '23514');
select test.denied('completion is at most 100', 'managerA', test.activity('Other', '''planned'', 101, null, null'), '23514');
select test.denied('a completed activity is at 100', 'managerA', test.activity('Other', '''completed'', 40, null, null'), '23514');
select test.eq('the team sees the plan: ' || u, u, 'select (select count(*) from public.activities) || '' '' || (select count(*) from public.tasks)', '1 1') from unnest(array['collectorA', 'viewerA', 'adminA']) u;
select test.eq('others do not', 'memberA', 'select (select count(*) from public.activities) || '' '' || (select count(*) from public.tasks)', '0 0');
select test.eq('an assignee cannot edit the task itself', 'collectorA', $q$ with u as (update public.tasks set title = 'Mine', status = 'done' returning 1) select count(*) from u $q$, '0');
select test.denied('tasks are not deleted, even by the owner', 'ownerA', 'delete from public.tasks');
select test.denied('activities are not deleted, even by the owner', 'ownerA', 'delete from public.activities');
select test.denied('an assignee cannot cancel', 'collectorA', $q$ select public.set_task_status(id, 'cancelled') from public.tasks $q$, '22023');
select test.eq('an assignee starts the task', 'collectorA', $q$ select public.set_task_status(id, 'in_progress') from public.tasks $q$, 'in_progress');
update public.tasks set status = 'cancelled';
select test.denied('a cancelled task stays cancelled for the assignee', 'collectorA', $q$ select public.set_task_status(id, 'open') from public.tasks $q$, 'P0002');
update public.tasks set status = 'open';
select test.check('status changes are in the log', (select count(*) = 1 from public.audit_log where table_name = 'tasks' and actor_id = test.id('collectorA') and old_data ->> 'status' = 'open' and new_data ->> 'status' = 'in_progress'));

-- ---------------------------------------------------------------- open work and what is overdue
insert into public.tasks (organization_id, project_id, title, due_date, status, assignee_id) values
  (test.org('a'), test.proj('p1'), 'Edge', (now() at time zone 'Pacific/Pago_Pago')::date, 'open', test.id('collectorA')),
  (test.org('a'), test.proj('p1'), 'Undated', null, 'open', null),
  (test.org('a'), test.proj('p1'), 'Finished', '2020-01-01', 'done', null),
  (test.org('a'), test.proj('p2'), 'Elsewhere', '2020-01-01', 'open', null);
insert into public.activities (organization_id, project_id, name, end_date, status, completion) values
  (test.org('a'), test.proj('p1'), 'Late activity', '2020-01-01', 'planned', 0),
  (test.org('a'), test.proj('p1'), 'Finished activity', '2020-01-01', 'completed', 100);
create function test.late() returns text language sql as $$
  select $q$ select string_agg(name, ', ' order by name) from public.open_work where overdue and name in ('Edge', 'Undated', 'Finished', 'Elsewhere', 'Late activity', 'Finished activity') $q$ $$;
-- Between these two zones the date always differs.
update public.organizations set timezone = 'Pacific/Pago_Pago' where slug = 'org-a';
select test.eq('due today is not overdue', 'ownerA', test.late(), 'Elsewhere, Late activity');
update public.organizations set timezone = 'Pacific/Kiritimati' where slug = 'org-a';
select test.eq('where it is already tomorrow, it is', 'ownerA', test.late(), 'Edge, Elsewhere, Late activity');
select test.eq('people see the work of their own projects: ' || u, u, test.late(), 'Edge, Late activity') from unnest(array['managerA', 'viewerA']) u;
select test.eq('and no other: ' || u, u, 'select count(*) from public.open_work', '0') from unnest(array['memberA', 'ownerB']) u;
select test.denied('nor anyone signed out', null, 'select count(*) from public.open_work');
update public.projects set status = 'completed' where id = test.proj('p2');
select test.eq('an ended project has no overdue work', 'ownerA', test.late(), 'Edge, Late activity');
update public.projects set status = 'draft' where id = test.proj('p2');
select test.denied('an unknown time zone cannot be saved: ' || z, 'ownerA', format('update public.organizations set timezone = %L', z), s)
  from (values ('Mars/Base', '22023'), ('UTC+99', '23514'), ('', '23514')) v (z, s);
update public.organizations set timezone = 'Asia/Baghdad' where slug = 'org-a';
delete from public.tasks where title in ('Edge', 'Undated', 'Finished', 'Elsewhere');
delete from public.activities where name in ('Late activity', 'Finished activity');

-- ---------------------------------------------------------------- documents
create function test.document(p_name text, p_restricted boolean default false, p_project text default 'p1') returns text language sql as $$
  select format('insert into public.documents (organization_id, project_id, name, restricted, uploaded_by) values (test.org(''a''), test.proj(%L), %L, %L, auth.uid()) returning id', p_project, p_name, p_restricted) $$;
create function test.path(p_name text) returns text language sql stable security definer as $$ select storage_path from public.documents where name = p_name $$;
grant execute on function test.path(text) to authenticated, anon;
-- What the storage service does for someone who sends, opens or removes a file.
create function test.send(p_path text) returns text language sql as $$
  select format('with i as (insert into storage.objects (bucket_id, name, metadata) values (''documents'', %L, ''{"size": 1234, "mimetype": "application/pdf"}'') returning 1) select count(*) from i', p_path) $$;
create function test.open(p_name text) returns text language sql as $$
  select format('select (select count(*) from public.documents where name = %L) || '' '' || (select count(*) from storage.objects where name = test.path(%L))', p_name, p_name) $$;
select test.denied(u || ' cannot add a document', u, test.document('Other')) from unnest(array['collectorA', 'viewerA', 'memberA', 'ownerB']) u;
select test.denied('nor can the MEAL officer in a project they are not on', 'mealA', test.document('Other', false, 'p2'));
select test.denied('nobody sends a file without announcing it', 'managerA', test.send(test.org('a') || '/' || test.proj('p1') || '/' || gen_random_uuid()));
select test.check('a manager announces documents', test.run_as('managerA', test.document('Plan.pdf')) not like 'ERROR%' and test.run_as('managerA', test.document('Contract.pdf', true)) not like 'ERROR%');
select test.check('so does the MEAL officer', test.run_as('mealA', test.document('Unsent.pdf')) not like 'ERROR%');
select test.check('the path names organization and project', test.path('Plan.pdf') like test.org('a') || '/' || test.proj('p1') || '/%');
select test.denied('the path cannot be chosen', 'managerA', $q$ insert into public.documents (organization_id, project_id, name, uploaded_by, storage_path) values (test.org('a'), test.proj('p1'), 'x', auth.uid(), 'x') $q$, '42');
select test.denied('nor the size', 'managerA', $q$ update public.documents set size_bytes = 1 $q$);
select test.denied('not finished before the file is there', 'managerA', $q$ select public.finish_document(id) from public.documents where name = 'Plan.pdf' $q$, 'P0002');
select test.denied('nobody else sends the file', u, test.send(test.path('Plan.pdf'))) from unnest(array['mealA', 'collectorA', 'ownerB']) u;
select test.eq('the announcer sends it', 'managerA', test.send(test.path(n)), '1') from unnest(array['Plan.pdf', 'Contract.pdf']) n;
select test.eq('not a document for others until finished', 'collectorA', test.open('Plan.pdf'), '0 0');
select test.denied('nobody else finishes it', 'mealA', format('select public.finish_document(%L)', (select id from public.documents where name = 'Plan.pdf')), 'P0002');
select test.eq('the announcer finishes it: ' || n, 'managerA', format('select public.finish_document(%L)', (select id from public.documents where name = n)), n) from unnest(array['Plan.pdf', 'Contract.pdf']) n;
select test.check('size and type come from the stored file', (select size_bytes = 1234 and mime_type = 'application/pdf' from public.documents where name = 'Plan.pdf'));
select test.denied('finished once', 'managerA', $q$ select public.finish_document(id) from public.documents where name = 'Plan.pdf' $q$, 'P0002');
select test.denied('and not sent again', 'managerA', test.send(test.path('Plan.pdf')));
select test.eq('the team opens it: ' || u, u, test.open('Plan.pdf'), '1 1') from unnest(array['managerA', 'mealA', 'collectorA', 'viewerA', 'adminA']) u;
select test.eq('others do not, even with its address: ' || u, u, test.open('Plan.pdf'), '0 0') from unnest(array['memberA', 'ownerB']) u;
select test.check('nor anyone signed out', test.run_as(null, format('select count(*) from storage.objects where name = %L', test.path('Plan.pdf'))) = '0');
select test.eq('a restricted one is open to: ' || u, u, test.open('Contract.pdf'), '1 1') from unnest(array['managerA', 'mealA', 'ownerA']) u;
select test.eq('and closed to: ' || u, u, test.open('Contract.pdf'), '0 0') from unnest(array['collectorA', 'viewerA', 'memberA']) u;
select test.eq('nobody replaces a file', 'managerA', $q$ with u as (update storage.objects set metadata = '{}' returning 1) select count(*) from u $q$, '0');
select test.eq('collectors remove nothing', 'collectorA', $q$ with f as (delete from storage.objects returning 1), d as (delete from public.documents returning 1) select (select count(*) from f) || ' ' || (select count(*) from d) $q$, '0 0');
select test.eq('the MEAL officer removes the file', 'mealA', format('with f as (delete from storage.objects where name = %L returning 1) select count(*) from f', test.path('Contract.pdf')), '1');
select test.eq('and its row', 'mealA', $q$ with d as (delete from public.documents where name = 'Contract.pdf' returning 1) select count(*) from d $q$, '1');
select test.check('the log tells of arrival and removal, not of announcements', (select string_agg(action || ' ' || (coalesce(new_data, old_data) ->> 'name'), ', ' order by id) from public.audit_log where table_name = 'documents') = 'update Plan.pdf, update Contract.pdf, delete Contract.pdf');
delete from public.documents where name = 'Unsent.pdf';

-- ---------------------------------------------------------------- forms
create function test.form(p_name text, p_project text default 'p1', p_by text default null) returns text language sql as $$
  select format('with i as (insert into public.forms (organization_id, project_id, name, created_by) values (test.org(''a''), test.proj(%L), %L, %s) returning id) select count(*) from i',
    p_project, p_name, case when p_by is null then 'auth.uid()' else format('test.id(%L)', p_by) end) $$;
create function test.fid(p text) returns uuid language sql stable security definer as $$ select id from public.forms where name = p $$;
grant execute on function test.fid(text) to authenticated, anon;
create function test.save(p_edits int, p_label text default 'pH', p_name text default 'Water quality') returns text language sql as $$
  select format('select public.save_form_draft(test.fid(''Water quality''), %L, null, %L, %s)', p_name,
    jsonb_build_object('next', 2, 'questions', case when p_label is null then '[]' else jsonb_build_array(jsonb_build_object('key', 'q1', 'label', p_label)) end), p_edits) $$;
create function test.publish(p_edits int) returns text language sql as $$ select format('select public.publish_form(test.fid(''Water quality''), %s)', p_edits) $$;
select test.eq(u || ' creates a form', u, test.form(n), '1') from (values ('mealA', 'Water quality'), ('managerA', 'Never published')) v (u, n);
select test.denied(u || ' cannot create a form', u, test.form('Other')) from unnest(array['collectorA', 'viewerA', 'memberA', 'ownerB']) u;
select test.denied('nor a manager in another project', 'managerA', test.form('Other', 'p2'));
select test.denied('nor in someone else''s name', 'managerA', test.form('Other', 'p1', 'mealA'));
select test.eq('the first save makes a draft', 'mealA', test.save(0), '1');
select test.eq('saving again counts on', 'managerA', test.save(1, 'pH value'), '2');
select test.denied('a colleague''s newer draft is not overwritten', 'mealA', test.save(1, 'Old'), '55000');
select test.denied('nor by someone who saw no draft', 'mealA', test.save(0, 'Old'), '55000');
select test.denied('nor published unseen', 'mealA', test.publish(1), '55000');
select test.denied(u || ' cannot save a draft', u, format('select public.save_form_draft(%L, ''Taken'', null, ''{"questions":[]}'', 2)', test.fid('Water quality')), 'P0002') from unnest(array['collectorA', 'viewerA', 'memberA', 'ownerB']) u;
select test.denied(u || ' cannot publish', u, format('select public.publish_form(%L, 2)', test.fid('Water quality')), 'P0002') from unnest(array['collectorA', 'viewerA', 'memberA', 'ownerB']) u;
select test.denied('nor anyone signed out', null, format('select public.publish_form(%L, 2)', test.fid('Water quality')));
select test.denied('a draft has a list of questions', 'mealA', format('select public.save_form_draft(%L, ''Water quality'', null, %L, 2)', test.fid('Water quality'), d), '23514') from unnest(array['{}', '[]', '{"questions":{}}']) d;
select test.denied('and a sensible size', 'mealA', test.save(2, repeat('x', 500001)), '23514');
select test.eq('collector sees no draft', 'collectorA', 'select (select count(*) from public.forms) || '' '' || (select count(*) from public.form_versions)', '0 0');
select test.denied('questions change only through the function', 'managerA', $q$ update public.form_versions set definition = '{"questions":[]}' $q$);
select test.denied('so do versions', 'managerA', $q$ insert into public.form_versions (organization_id, project_id, form_id, version, definition) values (test.org('a'), test.proj('p1'), test.fid('Water quality'), 9, '{"questions":[]}') $q$);
select test.denied('forms are not deleted, even by the owner', 'ownerA', 'delete from public.forms');
create function test.fv() returns uuid language sql stable security definer as $$ select id from public.form_versions where form_id = test.fid('Water quality') and version = 1 $$;
grant execute on function test.fv() to authenticated, anon;

-- Sends answers as the app does: acidity, and one photo named in advance.
create function test.submit(p_id text, p_ph text, p_site text default null, p_version text default 'test.fv()', p_corrects int default null, p_photo text default 'photo1') returns text language sql as $$
  select format('select public.save_submission(test.id(%L), %s, %s, ''2026-12-23 08:00+03'', %L, %L)', p_id, p_version,
    case when p_site is null then 'null' else format('(select id from public.sites where code = %L limit 1)', p_site) end,
    jsonb_build_object('q1', p_ph, 'q2', jsonb_build_array(test.id(p_photo))), p_corrects) $$;

-- ---------------------------------------------------------------- field data flow
select test.denied('unpublished form rejects submissions', 'collectorA', test.submit('sub1', '7.1'));
select test.eq('an empty draft can be saved', 'managerA', test.save(2, null), '3');
select test.denied('but not published', 'managerA', test.publish(3), '23514');
select test.eq('questions are back', 'managerA', test.save(3), '4');
select test.eq('manager publishes', 'managerA', test.publish(4), '1');
select test.check('publishing notes who, when and under which name', (select published_by = test.id('managerA') and published_at is not null and name = 'Water quality' from public.form_versions));
select test.denied('it is not published twice', 'managerA', test.publish(4), '55000');
select test.eq('now collectors see it, and no unpublished form', 'collectorA', 'select (select string_agg(name, chr(44)) from public.forms) || '' '' || (select count(*) from public.form_versions)', 'Water quality 1');
select test.eq('viewers do not', 'viewerA', 'select (select count(*) from public.forms) || '' '' || (select count(*) from public.form_versions)', '0 0');
select test.eq('unchanged questions make no new version', 'mealA', test.save(0), '0');
select test.eq('changed ones do', 'mealA', test.save(0, 'Acidity'), '1');
select test.eq('collectors keep the published one meanwhile', 'collectorA', $q$ select string_agg(version || (definition #>> '{questions,0,label}'), ',') from public.form_versions $q$, '1pH');
do $$ begin
  update public.form_versions set definition = '{"questions":[1]}' where version = 1;
  perform test.check('not even the server changes a published version', false);
exception when others then perform test.check('not even the server changes a published version', sqlstate = '42501', sqlerrm); end $$;
do $$ begin
  insert into public.form_versions (organization_id, project_id, form_id, version, definition) select organization_id, project_id, form_id, 9, definition from public.form_versions where version = 2;
  perform test.check('a form has one draft', false);
exception when others then perform test.check('a form has one draft', sqlstate = '23505', sqlerrm); end $$;
select test.check('the log tells of creating and publishing, not of saving or the questions',
  (select string_agg(table_name || ' ' || action || ' ' || (new_data ->> 'name'), ', ' order by id) = 'forms insert Water quality, forms insert Never published, form_versions update Water quality' from public.audit_log where table_name in ('forms', 'form_versions'))
  and (select bool_and(new_data ->> 'definition' = '[redacted]' and old_data ->> 'definition' = '[redacted]') from public.audit_log where table_name = 'form_versions'));
select test.eq('collector cannot archive', 'collectorA', $q$ with u as (update public.forms set archived_at = now() returning 1) select count(*) from u $q$, '0');
select test.eq('manager archives', 'managerA', $q$ with u as (update public.forms set archived_at = now() where name = 'Never published' returning 1) select count(*) from u $q$, '1');
select test.denied('an archived form is not edited', 'managerA', $q$ select public.save_form_draft(test.fid('Never published'), 'New', null, '{"questions":[]}', 0) $q$, 'P0002');
select test.eq('first sync creates', 'collectorA', test.submit('sub1', '7.1'), 'created');
select test.eq('retry of the same payload is a no-op', 'collectorA', test.submit('sub1', '7.1'), 'duplicate');
select test.eq('silent overwrite is refused', 'collectorA', test.submit('sub1', '9.9'), 'conflict');
select test.denied('someone else cannot reuse a submission id', 'mealA', test.submit('sub1', '1'));
select test.denied('viewer cannot submit', 'viewerA', test.submit('sub2', '7'));
select test.denied('other organization cannot submit', 'ownerB', test.submit('sub2', '7'));
select test.eq('manager submits too', 'managerA', test.submit('sub2', '6.8'), 'created');
select test.eq('a site of the project can be named', 'managerA', test.submit('sub2', '6.8', 'S1'), 'conflict');
select test.denied('nor can a draft be answered', 'managerA', test.submit('photo2', '1', null, '(select id from public.form_versions where version = 2)'));
select test.denied('answers are an object', 'collectorA', format('select public.save_submission(gen_random_uuid(), %L, null, now(), ''[]'')', test.fv()), '23514');
select test.denied('nobody writes the table directly', 'managerA', $q$ insert into public.submissions (id, organization_id, project_id, form_version_id, collected_at, answers) values (gen_random_uuid(), test.org('a'), test.proj('p1'), test.fv(), now(), '{}') $q$);
select test.check('the sender and the server''s time are noted', (select collected_by = test.id('collectorA') and received_at > now() - interval '1 hour' and collected_at = '2026-12-23 08:00+03' from public.submissions where id = test.id('sub1')));

-- photos: the answers name them first, then the row, then the file
create function test.photo(p_photo text, p_question text default 'q2', p_sub text default 'sub1') returns text language sql as $$
  select format('with i as (insert into public.submission_photos (id, organization_id, project_id, submission_id, question_key) values (test.id(%L), test.org(''a''), test.proj(''p1''), test.id(%L), %L) returning 1) select count(*) from i', p_photo, p_sub, p_question) $$;
create function test.photo_path() returns text language sql stable security definer as $$ select test.org('a') || '/' || test.proj('p1') || '/' || test.id('sub1') || '/' || test.id('photo1') $$;
grant execute on function test.photo_path() to authenticated, anon;
create function test.send_photo() returns text language sql as $$
  select 'with i as (insert into storage.objects (bucket_id, name, metadata) values (''photos'', test.photo_path(), ''{"size": 1000, "mimetype": "image/jpeg"}'') returning 1) select count(*) from i' $$;
create function test.see_photo() returns text language sql as $$
  select $q$ select (select count(*) from public.submission_photos) || ' ' || (select count(*) from storage.objects where bucket_id = 'photos') $q$ $$;
select test.denied('no photo file before its row', 'collectorA', test.send_photo());
select test.denied('no photo that the answers do not name', 'collectorA', test.photo('photo2'));
select test.denied('nor under another question', 'collectorA', test.photo('photo1', 'q1'));
select test.denied(u || ' adds no photo to someone else''s answers', u, test.photo('photo1')) from unnest(array['managerA', 'mealA', 'viewerA', 'ownerB']) u;
select test.eq('the collector announces the photo', 'collectorA', test.photo('photo1'), '1');
select test.denied('it is not finished before the file is there', 'collectorA', $q$ select public.finish_photo(test.id('photo1')) $q$, 'P0002');
select test.denied(u || ' does not send the file', u, test.send_photo()) from unnest(array['managerA', 'mealA', 'viewerA', 'ownerB']) u;
select test.eq('the collector sends it', 'collectorA', test.send_photo(), '1');
select test.denied('nobody else finishes it', 'managerA', $q$ select public.finish_photo(test.id('photo1')) $q$, 'P0002');
select test.eq('the collector finishes it, twice without harm', 'collectorA', $q$ select public.finish_photo(test.id('photo1'))::text || public.finish_photo(test.id('photo1'))::text $q$, '');
select test.check('its size comes from the stored file', (select size_bytes = 1000 and uploaded_at is not null from public.submission_photos));
select test.eq('the photo is open to ' || u, u, test.see_photo(), '1 1') from unnest(array['collectorA', 'managerA', 'mealA', 'ownerA']) u;
select test.eq('and closed to ' || u, u, test.see_photo(), '0 0') from unnest(array['viewerA', 'memberA', 'ownerB']) u;
select test.eq('photos are not changed or removed', 'collectorA', $q$ with u as (update storage.objects set metadata = '{}' where bucket_id = 'photos' returning 1), d as (delete from storage.objects where bucket_id = 'photos' returning 1) select (select count(*) from u) || ' ' || (select count(*) from d) $q$, '0 0');
create function test.review(p_id text, p_revision int, p_status text, p_decision text, p_note text default null) returns text language sql as $$
  select format('select public.review_submission(test.id(%L), %s, %L, %L, %L)::text', p_id, p_revision, p_status, p_decision, p_note) $$;
select test.denied('no self review', 'managerA', test.review('sub2', 1, 'submitted', 'approved'));
select test.denied(u || ' cannot review', u, test.review('sub1', 1, 'submitted', 'approved'), 'P0002') from unnest(array['collectorA', 'viewerA', 'memberA', 'ownerB']) u;
select test.denied('anonymous cannot review', null, test.review('sub1', 1, 'submitted', 'approved'));
select test.denied(d || ' needs a note', 'mealA', test.review('sub1', 1, 'submitted', d, '  '), '22023') from unnest(array['returned', 'rejected']) d;
select test.denied('no other decision', 'mealA', test.review('sub1', 1, 'submitted', d, 'x'), '22023') from unnest(array['submitted', 'verified', null]) d;
select test.denied('no correction before it is returned', 'collectorA', test.submit('subx', '7', null, 'test.fv()', 1));
select test.eq('nor of answers still waiting', 'collectorA', test.submit('sub1', '7.2', null, 'test.fv()', 1), 'conflict');
select test.eq('return for correction', 'mealA', test.review('sub1', 1, 'submitted', 'returned', ' check pH '), '');
select test.check('who decided, when and why is noted', (select reviewed_by = test.id('mealA') and reviewed_at is not null and review_note = 'check pH' from public.submissions where id = test.id('sub1')));
select test.eq('the first sending, arriving late, is no correction', 'collectorA', test.submit('sub1', '7.1'), 'duplicate');
select test.eq('nor are other answers that do not say so', 'collectorA', test.submit('sub1', '7.2'), 'conflict');
select test.denied('someone else does not correct them', 'managerA', test.submit('sub1', '7.2', null, 'test.fv()', 1));
select test.eq('correction accepted', 'collectorA', test.submit('sub1', '7.2', null, 'test.fv()', 1, 'photo2'), 'revised');
select test.eq('sending it again changes nothing', 'collectorA', test.submit('sub1', '7.2', null, 'test.fv()', 1, 'photo2'), 'duplicate');
select test.eq('nor does a second correction', 'collectorA', test.submit('sub1', '7.3', null, 'test.fv()', 1), 'conflict');
select test.check('old answers kept as a revision, with the reason',
  (select count(*) = 1 and bool_and(revision = 1 and answers ->> 'q1' = '7.1' and review_note = 'check pH' and reviewed_by = test.id('mealA')) from public.submission_revisions)
  and (select revision = 2 and status = 'submitted' and reviewed_by is null and review_note is null from public.submissions where id = test.id('sub1')));
select test.eq('earlier answers are open to ' || u, u, 'select count(*) from public.submission_revisions', '1') from unnest(array['collectorA', 'managerA', 'mealA', 'ownerA']) u;
select test.eq('and closed to ' || u, u, 'select count(*) from public.submission_revisions', '0') from unnest(array['viewerA', 'memberA', 'ownerB']) u;
select test.denied('nobody writes them directly', 'managerA', 'delete from public.submission_revisions');
select test.denied('stale review is refused', 'mealA', test.review('sub1', 1, 'submitted', 'approved'), '55000');
select test.eq('approve current revision', 'mealA', test.review('sub1', 2, 'submitted', 'approved'), '');
select test.eq('approved data is frozen', 'collectorA', test.submit('sub1', '5', null, 'test.fv()', 2), 'conflict');
select test.denied('no photo is added to it either', 'collectorA', test.photo('photo2'));
select test.denied('a decision someone else just made is not overruled unseen', 'managerA', test.review('sub1', 2, 'submitted', 'rejected', 'late'), '55000');
select test.denied('changing a decision needs a reason', 'managerA', test.review('sub1', 2, 'approved', 'rejected'), '22023');
select test.eq('then it can be changed', 'managerA', test.review('sub1', 2, 'approved', 'returned', 'photo is blurred'), '');
select test.eq('and a new photo is taken', 'collectorA', test.photo('photo2'), '1');
select test.eq('standing by the answers is a correction too', 'collectorA', test.submit('sub1', '7.2', null, 'test.fv()', 2, 'photo2'), 'revised');
select test.denied(u || ' cannot allow self review', u, $q$ select public.set_independent_review(test.proj('p1'), false) $q$, 'P0002') from unnest(array['managerA', 'mealA', 'memberA', 'ownerB']) u;
select test.eq('the owner can', 'ownerA', $q$ select public.set_independent_review(test.proj('p1'), false)::text $q$, '');
select test.eq('then a sender approves the own answers', 'managerA', test.review('sub2', 1, 'submitted', 'approved'), '');
select test.eq('and the owner forbids it again', 'ownerA', $q$ select public.set_independent_review(test.proj('p1'), true)::text $q$, '');
select test.denied('which counts for changes as well', 'managerA', test.review('sub2', 1, 'approved', 'returned', 'x'));
select test.eq('someone else returns them', 'mealA', test.review('sub2', 1, 'approved', 'returned', 'x'), '');
select test.check('the log tells the decisions, not the notes', (select count(*) = 7 and bool_and(new_data ->> 'review_note' = '[redacted]') from public.audit_log where table_name = 'submissions'));

-- ---------------------------------------------------------------- answers from a file
-- Undone at the end, so the counts of later tests stay as they are.
create function test.import(p_ids text[], p_file text default 'old.csv', p_version text default 'test.fv()', p_site text default 'null') returns text language sql as $$
  select format('select public.import_submissions(%s, %L, (select jsonb_agg(jsonb_build_object(''id'', test.id(i), ''site'', %s, ''collected_at'', ''2025-05-01 08:00+03'', ''answers'', ''{"q1":"7"}''::jsonb)) from unnest(%L::text[]) i))',
    p_version, p_file, p_site, p_ids) $$;
select test.denied(u || ' cannot import', u, test.import(array['imp1'])) from unnest(array['collectorA', 'viewerA', 'memberA', 'ownerB']) u;
select test.denied('nor anyone signed out', null, test.import(array['imp1']));
select test.denied('nor into a draft', 'mealA', test.import(array['imp1'], 'old.csv', '(select id from public.form_versions where version = 2)'));
select test.denied('a file has a name', 'mealA', test.import(array['imp1'], ' '), '22023');
select test.denied('200 rows at most', 'mealA', format('select public.import_submissions(test.fv(), ''x'', (select jsonb_agg(i) from generate_series(1, 201) i))'), '22023');
select test.denied('a site of another project is refused', 'mealA', test.import(array['imp1'], 'old.csv', 'test.fv()', 'gen_random_uuid()'), '23503');
select test.eq('a MEAL officer imports', 'mealA', test.import(array['imp1', 'imp2']), '2');
select test.eq('the same rows are stored once, new ones are added', 'managerA', test.import(array['imp1', 'imp2', 'imp3']), '1');
select test.check('imported answers wait for review and say where they come from',
  (select count(*) = 3 and bool_and(status = 'submitted' and imported_from = 'old.csv' and collected_at = '2025-05-01 08:00+03')
   from public.submissions where id in (test.id('imp1'), test.id('imp2'), test.id('imp3'))));
-- Within one import only: the clock of PGlite counts milliseconds, so two imports can begin at the same time here.
select test.check('rows of one import keep their order', (select a.received_at + interval '1 microsecond' = b.received_at
   from public.submissions a, public.submissions b where a.id = test.id('imp1') and b.id = test.id('imp2')));
select test.denied('who imported them does not review them', 'mealA', test.review('imp1', 1, 'submitted', 'approved'));
select test.eq('someone else does', 'managerA', test.review('imp1', 1, 'submitted', 'approved'), '');
select test.check('the log leaves out the name of the file',
  (select bool_and(new_data ->> 'imported_from' = '[redacted]') from public.audit_log where record_id = test.id('imp1')::text));
select test.check('answers given in the form name no file', (select bool_and(imported_from is null) from public.submissions where id in (test.id('sub1'), test.id('sub2'))));
delete from public.submissions where imported_from is not null;
select test.denied('direct table write is impossible', 'managerA', $q$ update public.submissions set status = 'approved' $q$);
select test.denied('published form cannot change', 'managerA', $q$ update public.form_versions set definition = '{"a":1}' $q$);
select test.eq('collector sees only own submissions', 'collectorA', 'select count(*) from public.submissions', '1');
select test.eq('MEAL officer sees all submissions', 'mealA', 'select count(*) from public.submissions', '2');
select test.eq('viewer sees no raw submissions', 'viewerA', 'select count(*) from public.submissions', '0');
select test.check('audit trail redacts answers',
  not exists (select 1 from public.audit_log where table_name = 'submissions' and (coalesce(new_data, old_data) ->> 'answers') is distinct from '[redacted]'));

-- ---------------------------------------------------------------- climate provenance
insert into climate.sources values ('demo', 'Demo', 'Demo', 'https://example.org', 'CC-BY', 'https://example.org', 'Demo credit');
insert into climate.datasets (source_id, code, version, name, data_kind, spatial_resolution, temporal_resolution, coverage_start, citation)
  values ('demo', 'd1', '1', 'D1', 'estimated', '0.05', 'daily', '1981-01-01', 'cite'), ('demo', 'd2', '1', 'D2', 'modelled', '0.05', 'daily', '1981-01-01', 'cite');
insert into climate.methodologies (code, version, name, name_ar, description, description_ar) values ('mean', '1', 'Mean', 'متوسط', 'x', 'x');
insert into climate.areas (kind, admin_level, pcode, name, geom, boundary_source, boundary_version)
  values ('admin', 1, 'T01', 'Test area', extensions.st_geomfromtext('POLYGON((44 33,45 33,45 34,44 34,44 33))', 4326), 'test', '1');
select test.check('every site gets an area', (select count(*) = 2 from climate.areas where kind = 'site'));
insert into climate.ingestion_runs (dataset_id, status, source_uri, payload_sha256, software_version, finished_at)
  select id, 'succeeded', 'https://example.org/' || code, repeat('b', 64), 'test', now() from climate.datasets where source_id = 'demo';
create function test.obs(p_value float8, p_day date, p_area text default 'Test area', p_ds text default 'd1', p_run text default 'd1') returns void language sql as $$
  insert into climate.observations (indicator_id, dataset_id, area_id, period_start, period_end, methodology_id, ingestion_run_id, value, finality)
  select 'rainfall', (select id from climate.datasets where code = p_ds), (select id from climate.areas where name = p_area), p_day, p_day,
    (select id from climate.methodologies where code = 'mean'), (select r.id from climate.ingestion_runs r join climate.datasets d on d.id = r.dataset_id where d.code = p_run), p_value, 'preliminary' $$;
create function test.raises(p_name text, p_sql text, p_state text) returns void language plpgsql as $$
begin execute p_sql; perform test.check(p_name, false, 'no error');
exception when others then perform test.check(p_name, sqlstate = p_state, sqlstate || ' ' || sqlerrm); end $$;
select test.obs(12.5, '2026-01-01'); select test.obs(3, '2026-01-01', 'Open site'); select test.obs(4, '2026-01-01', 'Hidden site');
select test.raises('fill value -999 is refused', $q$ select test.obs(-999, '2026-01-02') $q$, '23514');
select test.raises('NaN is refused', $q$ select test.obs('NaN', '2026-01-02') $q$, '23514');
select test.raises('missing value needs a reason', $q$ select test.obs(null, '2026-01-02') $q$, '23514');
select test.raises('run must match dataset', $q$ select test.obs(1, '2026-01-02', 'Test area', 'd1', 'd2') $q$, '23514');
select test.raises('duplicate current value is refused', $q$ select test.obs(9, '2026-01-01') $q$, '23505');
select test.raises('observation cannot be edited', $q$ update climate.observations set value = 1 $q$, '42501');
select test.raises('observation without methodology is refused', $q$ insert into climate.observations (indicator_id, dataset_id, area_id, period_start, period_end, ingestion_run_id, value, finality)
  select indicator_id, dataset_id, area_id, '2026-02-01', '2026-02-01', ingestion_run_id, 1, 'final' from climate.observations limit 1 $q$, '23502');
update climate.observations set superseded_at = now() where area_id = (select id from climate.areas where name = 'Test area');
select test.obs(13.1, '2026-01-01');
select test.check('corrected value keeps the earlier one', (select count(*) = 2 from climate.observations where area_id = (select id from climate.areas where name = 'Test area')));
select test.eq('member of A sees shared and own observations', 'mealA', 'select count(*) from climate.observation_details', '4');
select test.eq('viewer does not see the restricted site''s observation', 'viewerA', 'select count(*) from climate.observation_details', '3');
select test.eq('B sees only shared observations', 'ownerB', 'select count(*) from climate.observation_details', '2');
select test.eq('viewer does not see the restricted site', 'viewerA', 'select count(*) from public.sites', '1');
select test.eq('viewer cannot read it from the base table either', 'viewerA', 'select count(*) from climate.observations', '3');
select test.denied('users cannot write observations', 'ownerA', $q$ delete from climate.observations $q$);
select test.denied('users cannot read what was requested from providers', 'ownerA', 'select source_uri from climate.ingestion_runs');
select test.eq('the site''s view shows current values of visible sites', 'mealA', 'select count(*) from public.climate_values', '2');
select test.eq('and hides those of a restricted site from viewers', 'viewerA', 'select count(*) from public.climate_values', '1');
select test.eq('and shows another organization nothing', 'ownerB', 'select count(*) from public.climate_values', '0');
select test.check('and is closed to people who are not signed in', test.run_as(null, 'select count(*) from public.climate_values') like 'ERROR 42501%');
-- The worker: areas to compute, its own tables, nothing else.
create function test.worker(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  set local role raqim_worker;
  execute p_sql into v;
  reset role;
  return v;
exception when others then reset role; return 'ERROR ' || sqlstate; end $$;
grant usage on schema test to raqim_worker;
select test.check('the worker gets every site to compute', test.worker('select count(*) from private.climate_targets()') = '2');
select test.check('the worker can store a value', test.worker($q$ with one as (insert into climate.observations (indicator_id, dataset_id, area_id, period_start, period_end, methodology_id, ingestion_run_id, value, finality)
  select indicator_id, dataset_id, area_id, '2026-03-01', '2026-03-31', methodology_id, ingestion_run_id, 2, 'final' from climate.observations where project_id is null limit 1 returning 1) select count(*) from one $q$) = '1');
select test.check('the worker can supersede one', test.worker($q$ with one as (update climate.observations set superseded_at = now() where period_start = '2026-03-01' returning 1) select count(*) from one $q$) = '1');
select test.check('the worker cannot change a value', test.worker($q$ update climate.observations set value = 3 $q$) = 'ERROR 42501');
select test.check('the worker cannot delete values', test.worker($q$ delete from climate.observations $q$) = 'ERROR 42501');
select test.check('the worker cannot read ' || t, test.worker('select count(*) from ' || t) = 'ERROR 42501')
  from unnest(array['public.sites', 'public.projects', 'public.submissions', 'public.organization_members', 'public.profiles', 'auth.users']) t;

-- ---------------------------------------------------------------- MEAL
insert into public.results (organization_id, project_id, level, code, statement) values (test.org('a'), test.proj('p1'), 'output', 'O1', 'Trees planted');
insert into public.project_indicators (organization_id, project_id, result_id, code, name, definition, unit, kind, direction, aggregation, frequency, means_of_verification)
  select organization_id, project_id, id, 'I1', 'Trees', 'Count of trees', 'trees', 'number', 'increase', 'sum', 'quarterly', 'Field survey' from public.results;
insert into public.indicator_targets (organization_id, project_id, indicator_id, period_start, period_end, value)
  select organization_id, project_id, id, '2026-01-01', '2026-03-31', 500 from public.project_indicators;
create function test.measure(p_who text) returns void language sql as $$
  select test.run_as(p_who, $q$ insert into public.measurements (organization_id, project_id, indicator_id, period_start, period_end, value, method_note, entered_by)
    select organization_id, project_id, id, '2026-01-01', '2026-03-31', 420, 'survey count', auth.uid() from public.project_indicators returning id $q$) $$;
select test.measure('mealA');
create function test.m() returns uuid language sql stable security definer as $$ select id from public.measurements limit 1 $$;
grant execute on function test.m() to authenticated, anon;
select test.eq('viewer does not see drafts', 'viewerA', 'select count(*) from public.measurements', '0');
select test.denied('no verification without evidence', 'managerA', $q$ select public.verify_measurement(test.m()) $q$, '23514');
select test.run_as('mealA', $q$ insert into public.measurement_evidence (organization_id, project_id, measurement_id, submission_id)
  select organization_id, project_id, test.m(), id from public.submissions where id = test.id('sub2') returning id $q$);
select test.denied('unapproved evidence blocks verification', 'managerA', $q$ select public.verify_measurement(test.m()) $q$, '23514');
select test.denied('evidence cannot be of two kinds', 'mealA', $q$ insert into public.measurement_evidence (organization_id, project_id, measurement_id, submission_id, observation_id)
  select organization_id, project_id, test.m(), test.id('sub2'), (select min(id) from climate.observations) from public.measurements $q$, '23514');
select test.run_as('mealA', $q$ select public.review_submission(test.id('sub2'), 1, 'returned', 'approved', 'checked') $q$);
select test.denied('author cannot verify own figure', 'mealA', $q$ select public.verify_measurement(test.m()) $q$);
select test.eq('second person verifies', 'managerA', $q$ select public.verify_measurement(test.m())::text $q$, '');
select test.denied('verified figure cannot be edited', 'managerA', $q$ update public.measurements set value = 9999 $q$);
select test.denied('verified evidence cannot be removed', 'managerA', $q$ delete from public.measurement_evidence $q$);
select test.denied('status cannot be set directly', 'managerA', $q$ update public.measurements set status = 'verified' $q$);
select test.eq('viewer sees the verified figure', 'viewerA', 'select count(*) from public.measurements', '1');

-- ---------------------------------------------------------------- reports and AI
select test.run_as('mealA', $q$ insert into public.reports (organization_id, project_id, title, template_code, locale, period_start, period_end, created_by)
  values (test.org('a'), test.proj('p1'), 'Q1', 'quarterly@1', 'ar', '2026-01-01', '2026-03-31', auth.uid()) returning id $q$);
select test.run_as('mealA', $q$ insert into public.report_versions (report_id, version, organization_id, project_id, content, data_snapshot, ai_assisted, created_by)
  select id, 1, organization_id, project_id, '{}', '{}', false, auth.uid() from public.reports returning version $q$);
create function test.r() returns uuid language sql stable security definer as $$ select id from public.reports limit 1 $$;
grant execute on function test.r() to authenticated, anon;
select test.eq('viewer does not see a draft report', 'viewerA', 'select count(*) from public.report_versions', '0');
select test.denied('MEAL officer cannot approve a report', 'mealA', $q$ select public.approve_report(test.r(), 1) $q$, '40001');
select test.eq('manager approves', 'managerA', $q$ select public.approve_report(test.r(), 1)::text $q$, '');
select test.eq('viewer sees the approved version', 'viewerA', 'select count(*) from public.report_versions', '1');
select test.denied('approved report takes no new version', 'mealA', $q$ insert into public.report_versions (report_id, version, organization_id, project_id, content, data_snapshot, ai_assisted, created_by)
  values (test.r(), 2, test.org('a'), test.proj('p1'), '{}', '{}', false, auth.uid()) $q$);
select test.eq('viewer requests an export', 'viewerA', $q$ with i as (insert into public.report_exports (organization_id, project_id, report_id, version, format, created_by)
  values (test.org('a'), test.proj('p1'), test.r(), 1, 'pdf', auth.uid()) returning 1) select count(*) from i $q$, '1');
select test.denied('AI is off until the organization opts in', 'mealA', $q$ insert into public.ai_conversations (organization_id, project_id, user_id) values (test.org('a'), test.proj('p1'), auth.uid()) $q$);
update public.organizations set ai_enabled = true where id = test.org('a');
select test.run_as('mealA', $q$ insert into public.ai_conversations (organization_id, project_id, user_id) values (test.org('a'), test.proj('p1'), auth.uid()) returning id $q$);
insert into public.ai_messages (conversation_id, position, role, content) select id, 0, 'user', '[]' from public.ai_conversations;
insert into public.ai_usage (organization_id, feature, model, input_tokens, output_tokens, cost_usd) values (test.org('a'), 'assistant', 'm', 1, 1, 0.1);
insert into public.ai_budgets values (test.org('a'), 50);
select test.eq('author sees own conversation', 'mealA', 'select count(*) from public.ai_messages', '1');
select test.eq('even the owner cannot read it', 'ownerA', 'select count(*) from public.ai_messages', '0');
insert into public.notifications (organization_id, user_id, kind) values (test.org('a'), test.id('collectorA'), 'task_assigned');
insert into public.notification_preferences values (test.id('collectorA'), 'task_due', 'push', false);
insert into public.push_devices values ('tok', test.id('collectorA'), 'android');
select test.eq('assignee completes own task', 'collectorA', $q$ select public.set_task_status(id, 'done') from public.tasks $q$, 'done');
select test.denied('others cannot: ' || u, u, $q$ select public.set_task_status(id, 'open') from public.tasks $q$, 'P0002') from unnest(array['viewerA', 'managerA']) u;
select test.denied('nor can another organization', 'ownerB', format('select public.set_task_status(%L, ''open'')', (select id from public.tasks limit 1)), 'P0002');
select test.denied('nor anyone signed out', null, format('select public.set_task_status(%L, ''open'')', (select id from public.tasks limit 1)));

-- ---------------------------------------------------------------- invitations and roles
insert into public.organization_invitations (organization_id, email, role, token_hash)
  values (test.org('a'), 'newbie@example.org', 'guest', encode(sha256('secret-token'), 'hex'));
select test.denied('token hash is unreadable', 'ownerA', 'select token_hash from public.organization_invitations');
select test.denied('invitation is bound to the invited address', 'ownerB', $q$ select public.accept_invitation('secret-token') $q$, '22023');
select test.eq('invited person sees what it is for', 'newbie', $q$ select name || ' ' || role from public.invitation_preview('secret-token') $q$, 'Org A guest');
select test.eq('nobody else does, not even the owner', 'ownerA', $q$ select count(*) from public.invitation_preview('secret-token') $q$, '0');
select test.denied('anonymous cannot ask about invitations', null, $q$ select count(*) from public.invitation_preview('secret-token') $q$);
select test.eq('managers see member addresses', 'adminA', $q$ select (count(*) >= 7)::text from public.org_member_emails(test.org('a')) $q$, 'true');
select test.eq('members do not', 'memberA', $q$ select count(*) from public.org_member_emails(test.org('a')) $q$, '0');
select test.eq('nor does another organization', 'ownerB', $q$ select count(*) from public.org_member_emails(test.org('a')) $q$, '0');
select test.eq('invited person joins', 'newbie', $q$ select (public.accept_invitation('secret-token') = test.org('a'))::text $q$, 'true');
select test.eq('a used invitation shows nothing', 'newbie', $q$ select count(*) from public.invitation_preview('secret-token') $q$, '0');
select test.denied('token works once', 'newbie', $q$ select public.accept_invitation('secret-token') $q$, '22023');
select test.eq('guest without a project sees no project', 'newbie', 'select count(*) from public.projects', '0');
select test.eq('member without a role sees no project', 'memberA', 'select count(*) from public.projects', '0');
select test.eq('manager sees only own project', 'managerA', 'select count(*) from public.projects', '1');
select test.eq('owner sees every project of the organization', 'ownerA', 'select count(*) from public.projects', '2');
select test.denied('project manager cannot create projects', 'managerA', $q$ insert into public.projects (organization_id, code, name, created_by) values (test.org('a'), 'X', 'XX', auth.uid()) $q$);
select test.eq('admin cannot demote an owner', 'adminA', $q$ with u as (update public.organization_members set role = 'member' where role = 'owner' returning 1) select count(*) from u $q$, '0');
select test.denied('admin cannot promote to owner', 'adminA', $q$ update public.organization_members set role = 'owner' where user_id = auth.uid() $q$);
select test.eq('member cannot promote self', 'memberA', $q$ with u as (update public.organization_members set role = 'admin' where user_id = auth.uid() returning 1) select count(*) from u $q$, '0');
select test.denied('last owner cannot leave', 'ownerA', $q$ delete from public.organization_members where user_id = auth.uid() $q$, '23514');
select test.denied('user cannot unsuspend an organization', 'ownerA', $q$ update public.organizations set status = 'active' $q$);
select test.eq('the log names its people', 'adminA', $q$ select count(*) from public.audit_people(test.org('a'), array[test.id('newbie'), test.id('ownerA')]) $q$, '2');
select test.eq('but nobody from outside the organization', 'adminA', $q$ select count(*) from public.audit_people(test.org('a'), array[test.id('ownerB')]) $q$, '0');
select test.eq('members cannot ask', 'memberA', $q$ select count(*) from public.audit_people(test.org('a'), array[test.id('ownerA')]) $q$, '0');
select test.eq('nor can another organization', 'ownerB', $q$ select count(*) from public.audit_people(test.org('a'), array[test.id('ownerA')]) $q$, '0');
select test.eq('members cannot read the log', 'memberA', 'select count(*) from public.audit_log', '0');
select test.denied('audit log cannot be edited', 'ownerA', $q$ delete from public.audit_log $q$);
select test.raises('audit log is immutable even for the server', $q$ delete from public.audit_log $q$, '42501');
select test.check('audit log records actors', (select count(*) > 0 from public.audit_log where actor_kind = 'user' and actor_id = test.id('ownerA')));

-- ---------------------------------------------------------------- tenant isolation, checked against the catalog so new tables are covered
create function test.sweep() returns void language plpgsql as $$
declare t record; n_all text; n_b text; n_anon text;
begin
  for t in select c.oid, n.nspname, c.relname, c.relrowsecurity,
             exists (select 1 from pg_attribute where attrelid = c.oid and attname = 'organization_id' and not attisdropped) as has_org
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname in ('public', 'climate', 'private') and c.relkind = 'r' loop
    perform test.check(format('RLS on: %s.%s', t.nspname, t.relname), t.relrowsecurity);
    n_anon := test.run_as(null, format('select count(*) from %I.%I', t.nspname, t.relname));
    perform test.check(format('anonymous denied: %s.%s', t.nspname, t.relname), n_anon like 'ERROR 42501%', n_anon);
    if t.has_org and t.nspname <> 'private' then
      execute format('select count(*) from %I.%I where organization_id = $1', t.nspname, t.relname) into n_all using test.org('a');
      n_b := test.run_as('ownerB', format('select count(*) from %I.%I where organization_id = test.org(''a'')', t.nspname, t.relname));
      -- n_all > 0 proves the check is not passing on an empty table
      perform test.check(format('B cannot read A: %s.%s', t.nspname, t.relname), n_all::int > 0 and n_b = '0', format('A has %s rows, B sees %s', n_all, n_b));
    end if;
  end loop;
  for t in select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.prosecdef or has_function_privilege('anon', p.oid, 'execute')) loop
    perform test.check('no definer/anonymous function in public: ' || t.f, false);
  end loop;
end $$;
select test.sweep();
select test.eq('B sees no foreign profiles', 'ownerB', 'select count(*) from public.profiles', '1');
select test.eq('guest sees teammates only', 'viewerA', 'select count(*) from public.profiles', '4');
select test.raises('cross-tenant reference impossible even for the server',
  $q$ insert into public.sites (organization_id, project_id, code, name, geom) values (test.org('b'), test.proj('p1'), 'X', 'XX', extensions.st_geomfromtext('POINT(1 1)', 4326)) $q$, '23503');
select test.raises('cross-project reference impossible even for the server',
  $q$ insert into public.tasks (organization_id, project_id, site_id, title) select test.org('a'), test.proj('p2'), id, 'XX' from public.sites limit 1 $q$, '23503');
select test.denied('A manager cannot write into B', 'managerA', $q$ insert into public.sites (organization_id, project_id, code, name, geom) values (test.org('b'), test.proj('pb'), 'X', 'XX', extensions.st_geomfromtext('POINT(1 1)', 4326)) $q$);
select test.denied('a row cannot be moved to another tenant', 'ownerA', $q$ update public.sites set organization_id = test.org('b') $q$);

-- ---------------------------------------------------------------- suspension, MFA, jobs, deletion
update public.organizations set status = 'suspended' where id = test.org('a');
select test.eq('suspended organization: no data', 'ownerA', 'select count(*) from public.projects', '0');
select test.eq('suspended organization: still visible', 'ownerA', 'select count(*) from public.organizations', '1');
update public.organizations set status = 'active', require_mfa = true where id = test.org('a');
select test.eq('MFA required: aal1 sees nothing', 'ownerA', 'select count(*) from public.projects', '0');
select test.check('MFA required: aal2 works', test.run_as('ownerA', 'select count(*) from public.projects', 'aal2') = '2');
update public.organizations set require_mfa = false where id = test.org('a');

insert into private.jobs (kind, max_attempts) values ('demo', 1);
select test.check('job is claimed once', (select count(*) from private.claim_job(array['demo'])) = 1 and (select count(*) from private.claim_job(array['demo'])) = 0);
update private.jobs set locked_until = now() - interval '1 minute';
select count(*) from private.claim_job(array['demo']);
select test.check('job lost on its last attempt is marked dead', (select status = 'dead' from private.jobs));

update public.sites set geom = extensions.st_geomfromtext('POINT(44.5 33.3)', 4326) where code = 'S1';
update public.sites set name_ar = 'موقع' where code = 'S1';
select test.check('moving a site versions its area, renaming does not', (select count(*) = 2 from climate.areas where name = 'Open site'));
select test.eq('values of the former place are not shown for the new one', 'ownerA', $q$ select count(*) from public.climate_values where area_name = 'Open site' $q$, '0');
select test.check('only the present place is computed', (select count(*) = 2 from private.climate_targets()));
delete from public.project_members where user_id = test.id('collectorA');
select test.check('their task stays, without an assignee', (select count(*) = 1 from public.tasks where title = 'Visit S1' and assignee_id is null));
select test.eq('removal from project takes effect at once', 'collectorA', 'select count(*) from public.submissions', '0');
select test.raises('account of the last owner cannot be deleted', $q$ delete from auth.users where id = test.id('ownerB') $q$, '23514');
delete from auth.users where id in (test.id('mealA'), test.id('managerA'));
select test.check('deleting accounts keeps their records', (select count(*) = 1 from public.measurements where entered_by is null and verified_by is null and status = 'verified')
  and (select count(*) = 1 from public.report_versions where created_by is null));
delete from public.projects where id = test.proj('p1');
select test.check('deleting a project removes its data', (select count(*) = 0 from public.measurements) and (select count(*) = 0 from public.submissions)
  and (select count(*) = 0 from climate.areas where kind = 'site'));
delete from public.organizations where id = test.org('a');
select test.check('deleting an organization keeps its audit trail', (select count(*) = 0 from public.organization_members where organization_id = test.org('a'))
  and (select count(*) > 0 from public.audit_log where organization_id = test.org('a')));
