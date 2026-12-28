import { z } from 'zod';
import { answer, refuse } from '@/lib/api';
import { loadFormVersion } from '@/lib/field-work';

export const GET = (request: Request, { params }: RouteContext<'/api/v1/form-versions/[id]'>) =>
  answer(request, async ({ supabase }) => {
    const { id } = await params;
    return (z.uuid().safeParse(id).success && (await loadFormVersion(supabase, id))) || refuse('notFound');
  });
