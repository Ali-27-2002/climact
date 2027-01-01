import type { ReactNode } from 'react';
import type { ProjectStatus } from '@/lib/project-rules';

const tones: Record<ProjectStatus, string> = {
  draft: 'bg-line text-ink',
  pending_approval: 'bg-reed/15 text-reed',
  active: 'bg-river/15 text-river',
  on_hold: 'bg-reed/15 text-reed',
  completed: 'bg-river text-ground',
  cancelled: 'bg-alarm/15 text-alarm',
  archived: 'bg-line text-ink',
};
export const ProjectStatusTag = ({ status, children }: { status: ProjectStatus; children: ReactNode }) => (
  <span className={`inline-block rounded-full px-3 py-0.5 text-sm font-semibold ${tones[status]}`}>{children}</span>
);
