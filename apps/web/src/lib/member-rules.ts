import { z } from 'zod';

export const roles = ['owner', 'admin', 'member', 'guest'] as const;
export type Role = (typeof roles)[number];
/** Ownership is given to someone who is already a member, never by invitation. */
export const invitedRoles = ['member', 'admin', 'guest'] as const;

export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  role: z.enum(invitedRoles),
});
export const memberChange = z.object({
  user: z.uuid(),
  role: z.enum(roles),
  do: z.enum(['role', 'suspend', 'activate', 'remove']),
});

export type MemberProblem = 'email' | 'denied' | 'lastOwner' | 'invitation' | 'unavailable';
export type MemberState = { problem?: MemberProblem; link?: string; email?: string; role?: string };

export function memberProblem(code: string): MemberProblem {
  if (code === '42501') return 'denied';
  if (code === '23514') return 'lastOwner';
  if (code === '22023') return 'invitation';
  return 'unavailable';
}
