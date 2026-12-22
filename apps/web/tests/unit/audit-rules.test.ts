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
