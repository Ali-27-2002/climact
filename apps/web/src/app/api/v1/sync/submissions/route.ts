import { sendRequest, type SendReply } from '@climact/core';
import { answer, readBody } from '@/lib/api';
import { storeSubmissions } from '@/lib/field-sending';

export const POST = (request: Request) =>
  answer(request, async ({ supabase }): Promise<SendReply> => ({ results: await storeSubmissions(supabase, (await readBody(request, sendRequest)).submissions) }));
