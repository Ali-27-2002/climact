import { expect, test } from 'vitest';
import { type AuditEntry, describe as tell } from '../../src/lib/audit-rules';

const entry = (e: Partial<AuditEntry>): AuditEntry => ({
  id: 1, actor_id: 'a', action: 'update', table_name: 'organizations', record_id: 'r', old_data: null, new_data: null, created_at: '', ...e,
});
const member = { table_name: 'organization_members', record_id: 'b' };
const invitation = { table_name: 'organization_invitations' };
const team = { table_name: 'project_members', record_id: 'p:b' };

test.each([
  ['orgCreated', { action: 'insert' }],
  ['orgChanged', {}],
  ['joined', { ...member, actor_id: 'b', action: 'insert' }],
  ['memberAdded', { ...member, action: 'insert' }],
  ['memberChanged', member],
  ['left', { ...member, actor_id: 'b', action: 'delete' }],
  ['memberRemoved', { ...member, action: 'delete' }],
  ['memberRemoved', { ...member, actor_id: null, action: 'delete' }],
  ['invited', { ...invitation, action: 'insert' }],
  ['inviteAccepted', { ...invitation, old_data: { accepted_at: null }, new_data: { accepted_at: 'x' } }],
  ['inviteRevoked', { ...invitation, old_data: { revoked_at: null }, new_data: { revoked_at: 'x' } }],
  ['other', { ...invitation, old_data: { invited_by: 'a' }, new_data: { invited_by: null } }],
  ['projectCreated', { table_name: 'projects', action: 'insert' }],
  ['projectChanged', { table_name: 'projects' }],
  ['teamAdded', { ...team, action: 'insert' }],
  ['teamChanged', team],
  ['teamRemoved', { ...team, action: 'delete' }],
  ['siteCreated', { table_name: 'sites', action: 'insert' }],
  ['siteChanged', { table_name: 'sites', old_data: { location_changed_at: '1' }, new_data: { location_changed_at: '1' } }],
  ['siteMoved', { table_name: 'sites', old_data: { location_changed_at: '1' }, new_data: { location_changed_at: '2' } }],
  ['siteArchived', { table_name: 'sites', old_data: { archived_at: null }, new_data: { archived_at: '1' } }],
  ['siteRestored', { table_name: 'sites', old_data: { archived_at: '1' }, new_data: { archived_at: null } }],
  ['activityCreated', { table_name: 'activities', action: 'insert' }],
  ['activityChanged', { table_name: 'activities' }],
  ['taskCreated', { table_name: 'tasks', action: 'insert' }],
  ['taskChanged', { table_name: 'tasks' }],
  ['other', { table_name: 'tasks', action: 'delete' }],
  ['documentAdded', { table_name: 'documents', old_data: { uploaded_at: null }, new_data: { uploaded_at: '1' } }],
  ['documentChanged', { table_name: 'documents', old_data: { uploaded_at: '1', restricted: false }, new_data: { uploaded_at: '1', restricted: true } }],
  ['documentRemoved', { table_name: 'documents', action: 'delete' }],
  ['formCreated', { table_name: 'forms', action: 'insert' }],
  ['formChanged', { table_name: 'forms', old_data: { name: 'A' }, new_data: { name: 'B' } }],
  ['formArchived', { table_name: 'forms', old_data: { archived_at: null }, new_data: { archived_at: '1' } }],
  ['formRestored', { table_name: 'forms', old_data: { archived_at: '1' }, new_data: { archived_at: null } }],
  ['formPublished', { table_name: 'form_versions' }],
  ['answersApproved', { table_name: 'submissions', old_data: { revision: 1, status: 'submitted' }, new_data: { revision: 1, status: 'approved' } }],
  ['answersReturned', { table_name: 'submissions', old_data: { revision: 1, status: 'approved' }, new_data: { revision: 1, status: 'returned' } }],
  ['answersRejected', { table_name: 'submissions', old_data: { revision: 1, status: 'submitted' }, new_data: { revision: 1, status: 'rejected' } }],
  ['answersCorrected', { table_name: 'submissions', old_data: { revision: 1, status: 'returned' }, new_data: { revision: 2, status: 'submitted' } }],
  ['other', { table_name: 'submissions', old_data: { revision: 1, status: 'approved', collected_by: 'a' }, new_data: { revision: 1, status: 'approved', collected_by: null } }],
  ['other', { table_name: 'something_new' }],
] as [string, Partial<AuditEntry>][])('%s', (event, e) => expect(tell(entry(e)).event).toBe(event));

test('only fields that changed are listed, and technical ones never', () => {
  const old_data = { name: 'A', website: null, require_mfa: false, updated_at: '1', created_by: 'a' };
  const new_data = { name: 'A', website: 'https://a.test', require_mfa: true, updated_at: '2', created_by: null };
  expect(tell(entry({ old_data, new_data })).changes).toEqual([
    { field: 'website', from: null, to: 'https://a.test' },
    { field: 'require_mfa', from: false, to: true },
  ]);
});

test('a team entry tells the project and the person', () => {
  expect(tell(entry(team))).toMatchObject({ project: 'p', person: 'b' });
  expect(tell(entry({ table_name: 'projects', record_id: 'p' }))).toMatchObject({ project: 'p', person: undefined });
});

test('sites, activities and tasks tell their project and name', () => {
  const row = { project_id: 'p', code: 'S-1', name: 'Well', title: 'Visit' };
  expect(tell(entry({ table_name: 'sites', new_data: row }))).toMatchObject({ project: 'p', item: 'S-1 · Well' });
  expect(tell(entry({ table_name: 'activities', new_data: row }))).toMatchObject({ project: 'p', item: 'Well' });
  expect(tell(entry({ table_name: 'tasks', new_data: row }))).toMatchObject({ project: 'p', item: 'Visit' });
});

test('a published form tells its name and version, and lists no changes', () => {
  const row = { project_id: 'p', version: 2 };
  expect(tell(entry({ table_name: 'form_versions', old_data: { ...row, name: null }, new_data: { ...row, name: 'Wells' } }))).toMatchObject({
    event: 'formPublished', project: 'p', item: 'Wells · 2', changes: [],
  });
});
