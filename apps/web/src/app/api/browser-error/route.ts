import { z } from 'zod';
import { log, organizationIn, scrub } from '@/lib/log';

const schema = z.object({ name: z.string().max(100), message: z.string().max(1000), path: z.string().max(500) });

// Open to visitors who are not signed in, so it only accepts small reports from our own pages and stores nothing.
export async function POST(request: Request) {
  const size = Number(request.headers.get('content-length') ?? Infinity);
  if (request.headers.get('sec-fetch-site') !== 'same-origin' || size > 8000) return new Response(null, { status: 400 });
  const report = schema.safeParse(await request.json().catch(() => null));
  if (!report.success) return new Response(null, { status: 400 });
  const { name, message, path } = report.data;
  log('browser_error', { organization: organizationIn(path), name: scrub(name), message: scrub(message), path: scrub(path) });
  return new Response(null, { status: 204 });
}
