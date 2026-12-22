import { headers } from 'next/headers';
import { log, requestIdHeader } from './log';

/** For a form that could not be completed: the person sees a general message, the reason goes here. */
export async function logFailure(event: string, step: string, error: { code?: string; status?: number }) {
  const requestId = (await headers()).get(requestIdHeader);
  log(event, { requestId, step, code: error.code, status: error.status });
}
