// Stand-in for Supabase Auth, so sign-in can be tested on any computer without accounts or emails.
// It copies the answers of the real service that the app depends on. GET /_mail returns the last link "sent".
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const users = new Map();
const sessions = new Map(); // refresh token -> { user, id }
const codes = new Map();
const mail = new Map();

const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
function token(user, session, seconds) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, session_id: session, role: 'authenticated', aal: 'aal1', iat: now, exp: now + seconds })}`;
  return `${body}.${createHmac('sha256', 'test').update(body).digest('base64url')}`;
}
const view = ({ id, email, name }) => ({ id, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: { full_name: name }, created_at: new Date().toISOString() });
// Addresses starting with "short-" first get a session that is about to expire; renewed ones last an hour.
function open(user, renewed = false) {
  const seconds = user.email.startsWith('short-') && !renewed ? 5 : 3600;
  const id = randomUUID();
  const refresh_token = randomUUID();
  sessions.set(refresh_token, { user, id });
  return { access_token: token(user, id, seconds), refresh_token, token_type: 'bearer', expires_in: seconds, expires_at: Math.floor(Date.now() / 1000) + seconds, user: view(user) };
}
function current(req) {
  try {
    const { session_id } = JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url'));
    return [...sessions.values()].find((s) => s.id === session_id);
  } catch {
    return undefined;
  }
}
function send(email, body, url) {
  const code = randomUUID();
  codes.set(code, { email, challenge: body.code_challenge });
  const link = new URL(url.searchParams.get('redirect_to'));
  link.searchParams.set('code', code);
  mail.set(email, link.href);
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let text = '';
  for await (const chunk of req) text += chunk;
  const body = text ? JSON.parse(text) : {};
  const reply = (status, data) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(data === undefined ? '' : JSON.stringify(data));
  };
  const fail = (status, error_code) => reply(status, { code: status, error_code, msg: error_code });
  const route = `${req.method} ${url.pathname}`;

  if (route === 'GET /_mail') return reply(200, { link: mail.get(url.searchParams.get('email')) ?? null });
  if (route === 'POST /auth/v1/signup') {
    const known = users.get(body.email);
    // Like the real service: a known address gets an ordinary-looking answer and no email.
    if (known) return reply(200, view({ ...known, id: randomUUID() }));
    const user = { id: randomUUID(), email: body.email, password: body.password, name: body.data.full_name, confirmed: false };
    users.set(user.email, user);
    send(user.email, body, url);
    return reply(200, view(user));
  }
  if (route === 'POST /auth/v1/recover') {
    if (users.has(body.email)) send(body.email, body, url);
    return reply(200, {});
  }
  if (route === 'POST /auth/v1/token') {
    const grant = url.searchParams.get('grant_type');
    if (grant === 'password') {
      const user = users.get(body.email);
      if (!user || user.password !== body.password) return fail(400, 'invalid_credentials');
      if (!user.confirmed) return fail(400, 'email_not_confirmed');
      return reply(200, open(user));
    }
    if (grant === 'pkce') {
      const found = codes.get(body.auth_code);
      codes.delete(body.auth_code);
      if (!found) return fail(404, 'flow_state_not_found');
      if (createHash('sha256').update(body.code_verifier).digest('base64url') !== found.challenge) return fail(400, 'bad_code_verifier');
      const user = users.get(found.email);
      user.confirmed = true;
      return reply(200, open(user));
    }
    const old = sessions.get(body.refresh_token);
    if (!old) return fail(400, 'refresh_token_not_found');
    sessions.delete(body.refresh_token);
    return reply(200, open(old.user, true));
  }

  const session = current(req);
  if (route === 'GET /auth/v1/user') return session ? reply(200, view(session.user)) : fail(403, 'session_not_found');
  if (route === 'PUT /auth/v1/user') {
    if (!session) return fail(403, 'session_not_found');
    if (session.user.password === body.password) return fail(422, 'same_password');
    session.user.password = body.password;
    return reply(200, view(session.user));
  }
  if (route === 'POST /auth/v1/logout') {
    const others = url.searchParams.get('scope') === 'others';
    for (const [key, s] of sessions) if (session && s.user === session.user && (s.id === session.id) !== others) sessions.delete(key);
    return reply(204);
  }
  if (route === 'GET /rest/v1/profiles') return session ? reply(200, { full_name: session.user.name }) : fail(401, 'no_session');
  if (route === 'GET /') return reply(200, {});
  reply(404, { msg: route });
}).listen(3199, () => console.log('fake supabase on 3199'));
