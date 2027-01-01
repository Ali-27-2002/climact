-- Two sites in one grid cell of NASA POWER, one field, one far outside Iraq, and one archived.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'owner@example.test');
insert into public.organizations (id, name, slug, kind) values ('00000000-0000-4000-8000-00000000000a', 'Test', 'test', 'ngo');
insert into public.projects (id, organization_id, code, name) values ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000a', 'P', 'Project');
insert into public.sites (organization_id, project_id, code, name, geom, archived_at)
select '00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b', code, 'Site ' || code, extensions.st_geomfromtext(shape, 4326), archived::timestamptz
from (values ('A', 'POINT(45.28 31.31)', null), ('B', 'POINT(45.30 31.33)', null),
             ('FIELD', 'POLYGON((47.02 30.52, 47.09 30.52, 47.09 30.58, 47.02 30.58, 47.02 30.52))', null),
             ('FAR', 'POINT(2 48)', null), ('OLD', 'POINT(44 33)', '2026-01-01')) v(code, shape, archived);
