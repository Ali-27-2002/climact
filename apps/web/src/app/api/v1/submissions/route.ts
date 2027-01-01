import type { SentWork } from '@climact/core';
import { answer } from '@/lib/api';
import { loadSent } from '@/lib/field-sending';

export const GET = (request: Request) =>
  answer(request, async ({ supabase, person }): Promise<SentWork> => ({ submissions: await loadSent(supabase, person) }));
