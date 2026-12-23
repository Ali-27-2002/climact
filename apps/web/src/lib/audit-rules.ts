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
  'code', 'start_date', 'end_date', 'funder', 'budget_amount', 'budget_currency', 'location_sensitivity',
  'title', 'completion', 'responsible_id', 'assignee_id', 'due_date', 'priority', 'restricted', 'require_independent_review',
] as const;
export type AuditField = (typeof auditFields)[number];
export type AuditEvent =
  | 'orgCreated' | 'orgChanged' | 'joined' | 'memberAdded' | 'memberChanged' | 'left' | 'memberRemoved'
  | 'invited' | 'inviteAccepted' | 'inviteRevoked'
  | 'projectCreated' | 'projectChanged' | 'teamAdded' | 'teamChanged' | 'teamRemoved'
  | 'siteCreated' | 'siteChanged' | 'siteMoved' | 'siteArchived' | 'siteRestored'
  | 'activityCreated' | 'activityChanged' | 'taskCreated' | 'taskChanged'
  | 'documentAdded' | 'documentChanged' | 'documentRemoved'
  | 'formCreated' | 'formChanged' | 'formArchived' | 'formRestored' | 'formPublished'
  | 'answersApproved' | 'answersReturned' | 'answersRejected' | 'answersCorrected' | 'other';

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
  if (table_name === 'projects' && action !== 'delete') return action === 'insert' ? 'projectCreated' : 'projectChanged';
  if (table_name === 'project_members') return action === 'insert' ? 'teamAdded' : action === 'delete' ? 'teamRemoved' : 'teamChanged';
  if (table_name === 'sites' && action === 'insert') return 'siteCreated';
  if (table_name === 'sites' && action === 'update') {
    if (!old_data?.archived_at !== !new_data?.archived_at) return new_data?.archived_at ? 'siteArchived' : 'siteRestored';
    return old_data?.location_changed_at !== new_data?.location_changed_at ? 'siteMoved' : 'siteChanged';
  }
  if (table_name === 'activities' && action !== 'delete') return action === 'insert' ? 'activityCreated' : 'activityChanged';
  if (table_name === 'tasks' && action !== 'delete') return action === 'insert' ? 'taskCreated' : 'taskChanged';
  if (table_name === 'documents' && action === 'delete') return 'documentRemoved';
  if (table_name === 'documents' && action === 'update') return old_data?.uploaded_at ? 'documentChanged' : 'documentAdded';
  if (table_name === 'forms' && action === 'insert') return 'formCreated';
  if (table_name === 'forms' && action === 'update') {
    if (!old_data?.archived_at !== !new_data?.archived_at) return new_data?.archived_at ? 'formArchived' : 'formRestored';
    return 'formChanged';
  }
  if (table_name === 'form_versions' && action === 'update') return 'formPublished';
  if (table_name === 'submissions' && action === 'update') {
    if (old_data?.revision !== new_data?.revision) return 'answersCorrected';
    if (old_data?.status !== new_data?.status)
      return new_data?.status === 'approved' ? 'answersApproved' : new_data?.status === 'returned' ? 'answersReturned' : 'answersRejected';
  }
  return 'other';
}

/** Tables whose rows belong to a project and are told by their name. */
const itemName: Record<string, (row: Row) => string> = {
  sites: (row) => `${row.code} · ${row.name}`,
  activities: (row) => String(row.name),
  tasks: (row) => String(row.title),
  documents: (row) => String(row.name),
  forms: (row) => String(row.name),
  submissions: () => '', // the answers themselves stay out of the log
  form_versions: (row) => `${row.name} · ${row.version}`,
};

/** What an entry of the log says, without words, so both languages can tell it. */
export function describe(entry: AuditEntry) {
  const { old_data, new_data } = entry;
  const row = new_data ?? old_data ?? {};
  // A team entry is recorded under "project:person".
  const [teamProject, teamPerson] = entry.table_name === 'project_members' ? entry.record_id.split(':') : [];
  return {
    event: eventOf(entry),
    /** The member it is about; for answers, who sent them. */
    person:
      entry.table_name === 'organization_members'
        ? entry.record_id
        : entry.table_name === 'submissions' && row.collected_by ? String(row.collected_by) : teamPerson,
    /** The project it is about. */
    project: entry.table_name === 'projects' ? entry.record_id : itemName[entry.table_name] ? String(row.project_id) : teamProject,
    /** The site, activity or task it is about. Empty for answers. */
    item: itemName[entry.table_name]?.(row),
    /** The invited address. */
    email: entry.table_name === 'organization_invitations' ? String(row.email) : undefined,
    role: entry.action !== 'update' && row.role ? String(row.role) : undefined,
    changes:
      old_data && new_data && entry.table_name !== 'form_versions' // its name is only copied from the form
        ? auditFields
            .filter((field) => old_data[field] !== new_data[field])
            .map((field) => ({ field, from: old_data[field], to: new_data[field] }))
        : [],
  };
}
