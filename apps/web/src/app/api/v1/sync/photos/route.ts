import { photoRequest, type PhotoReply } from '@climact/core';
import { answer, readBody } from '@/lib/api';
import { takePhoto } from '@/lib/field-sending';

export const POST = (request: Request) =>
  answer(request, async ({ supabase }): Promise<PhotoReply> => takePhoto(supabase, await readBody(request, photoRequest)));
