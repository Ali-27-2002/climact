// One JSON line per problem, on the server's error output, where the host collects it.
// Never names, answers, addresses or links that open something.

export const requestIdHeader = 'x-request-id';

type HeaderBag = Record<string, string | string[] | undefined>;
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Email addresses, session tokens, keys and invitation links; ids stay, they are needed to find the cause. */
export const scrub = (text: string, limit = 300) =>
  text
    .replace(/[^\s"'<>()=,;:/]+@[^\s"'<>()=,;:/]+/g, '[email]')
    .replace(/eyJ[\w-]+(\.[\w-]+)*|sb_[a-z]+_[\w-]+/g, '[secret]')
    .replace(/[\w-]{40,}/g, '[secret]')
    .slice(0, limit);

export function describeError(error: unknown) {
  if (!(error instanceof Error)) return { name: typeof error };
  const { digest } = error as { digest?: unknown };
  const frames = (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 8);
  return {
    name: error.name,
    message: scrub(error.message),
    ...(digest ? { code: String(digest) } : {}),
    stack: frames.map((line) => scrub(line.trim(), 200)),
  };
}

/** The organization is in the address; the rest of the address may hold a secret, so it is left out. */
export const organizationIn = (path: string) => path.match(/^\/(?:ar|en)\/o\/([a-z0-9-]{3,60})(?=[/?]|$)/)?.[1];

export const requestIdIn = (headers: HeaderBag) => {
  const id = headers[requestIdHeader];
  return typeof id === 'string' && uuid.test(id) ? id : undefined;
};

export function log(event: string, details: Record<string, unknown>) {
  console.error(JSON.stringify({ time: new Date().toISOString(), level: 'error', event, ...details }));
}
