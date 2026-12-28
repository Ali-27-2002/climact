import type { FieldWork } from '@climact/core';
import { answer } from '@/lib/api';
import { loadFieldWork } from '@/lib/field-work';

export const GET = (request: Request) =>
  answer(request, ({ supabase, secondStepUsed }): Promise<FieldWork> => loadFieldWork(supabase, secondStepUsed));
