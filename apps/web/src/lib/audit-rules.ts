type Row = Record<string, unknown>;
export type AuditEntry = {
  id: number;
  actor_id: string | null;
  action: 'insert' | 'update' | 'delete';
  table_name: string;
  record_id: string;
  old_data: Row | null;
  new_data: Row | null;
  created_at: string;
};

export const auditFields = [
  'name', 'name_ar', 'kind', 'country_code', 'website', 'description', 'default_locale', 'timezone', 'require_mfa', 'ai_enabled', 'status', 'role',
] as const;
export type AuditField = (typeof auditFields)[number];
export type AuditEvent =
  | 'orgCreated' | 'orgChanged' | 'joined' | 'memberAdded' | 'memberChanged' | 'left' | 'memberRemoved'
  | 'invited' | 'inviteAccepted' | 'inviteRevoked' | 'other';

function eventOf({ table_name, action, actor_id, record_id, old_data, new_data }: AuditEntry): AuditEvent {
  const self = actor_id === record_id;
  if (table_name === 'organizations' && action !== 'delete') return action === 'insert' ? 'orgCreated' : 'orgChanged';
  if (table_name === 'organization_members') {
    if (action === 'insert') return self ? 'joined' : 'memberAdded';
    if (action === 'delete') return self ? 'left' : 'memberRemoved';
    return 'memberChanged';
  }
  if (table_name === 'organization_invitations') {
    if (action === 'insert') return 'invited';
    if (action === 'update' && !old_data?.accepted_at && new_data?.accepted_at) return 'inviteAccepted';
    if (action === 'update' && !old_data?.revoked_at && new_data?.revoked_at) return 'inviteRevoked';
  }
  return 'other';
}

/** What an entry of the log says, without words, so both languages can tell it. */
export function describe(entry: AuditEntry) {
  const { old_data, new_data } = entry;
  const row = new_data ?? old_data ?? {};
  return {
    event: eventOf(entry),
    /** The member it is about. */
    person: entry.table_name === 'organization_members' ? entry.record_id : undefined,
    /** The invited address. */
    email: entry.table_name === 'organization_invitations' ? String(row.email) : undefined,
    role: entry.action !== 'update' && row.role ? String(row.role) : undefined,
    changes:
      old_data && new_data
        ? auditFields
            .filter((field) => old_data[field] !== new_data[field])
            .map((field) => ({ field, from: old_data[field], to: new_data[field] }))
        : [],
  };
}
