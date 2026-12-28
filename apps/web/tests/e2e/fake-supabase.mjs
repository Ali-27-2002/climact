// Stand-in for Supabase, so the site can be tested on any computer without accounts or emails.
// Sign-in is imitated. Data is not: requests run on an in-memory Postgres with the real migrations,
// as the signed-in person, so the real access rules decide.
// It copies the answers of the real service that the app depends on. GET /_mail returns the last link "sent".
import { createHash, createHmac, randomInt, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { totp } from './totp.mjs';

const repo = join(import.meta.dirname, '../../../..');
const migrations = join(repo, 'supabase/migrations');
const db = await PGlite.create({ extensions: { postgis } });
await db.exec(readFileSync(join(repo, 'docs/schema/tests/00_supabase_shim.sql'), 'utf8'));
for (const file of readdirSync(migrations).sort()) await db.exec(readFileSync(join(migrations, file), 'utf8'));

const word = (name) => {
  if (!/^\w+$/.test(name)) throw Object.assign(new Error(`not supported here: ${name}`), { code: 'FAKE' });
  return name;
};
/** The small part of the PostgREST language that the app uses. */
function toSql(method, path, query, body) {
  const [, rpc, name] = path.match(/^\/rest\/v1\/(rpc\/)?(\w+)$/);
  if (rpc) {
    const args = Object.keys(body);
    return [`select to_jsonb(r) as row from public.${name}(${args.map((a, i) => `${word(a)} => $${i + 1}`)}) r`, Object.values(body)];
  }
  const params = ['PATCH', 'POST'].includes(method) ? [JSON.stringify(body)] : [];
  const where = [];
  let order = '';
  let limit = '';
  for (const [key, value] of query) {
    if (key === 'select' || key === 'columns') continue;
    if (key === 'order') order = ` order by ${word(value.replace(/\.(asc|desc)$/, ''))}${value.endsWith('.desc') ? ' desc' : ''}`;
    else if (key === 'limit') limit = ` limit ${Number(value)}`;
    else if (value.startsWith('lt.')) where.push(`${word(key)} < $${params.push(value.slice(3))}`);
    else if (value.startsWith('gt.')) where.push(`${word(key)} > $${params.push(value.slice(3))}`);
    else if (value.startsWith('in.(')) where.push(`${word(key)}::text = any($${params.push(value.slice(4, -1).split(','))})`);
    else if (value.startsWith('eq.')) where.push(`${word(key)}::text = $${params.push(value.slice(3))}`);
    else if (value.startsWith('neq.')) where.push(`${word(key)}::text <> $${params.push(value.slice(4))}`);
    else if (value === 'not.is.null') where.push(`${word(key)} is not null`);
    else if (value === 'is.null') where.push(`${word(key)} is null`);
    else word(`${key}=${value}`);
  }
  const filter = where.length ? ` where ${where.join(' and ')}` : '';
  const columns = (query.get('select')?.split(',') ?? []).map(word);
  const row = `jsonb_build_object(${columns.map((c) => `'${c}', ${c}`)}) as row`;
  if (method === 'GET') return [`select ${row} from public.${name}${filter}${order}${limit}`, params];
  if (method === 'DELETE') return [`delete from public.${name}${filter} returning ${row}`, params];
  const set = Object.keys(body).map(word);
  if (method === 'POST') return [`insert into public.${name} (${set}) select ${set} from jsonb_populate_record(null::public.${name}, $1::jsonb)${columns.length ? ` returning ${row}` : ''}`, params];
  if (method !== 'PATCH') word(`${method} ${name}`);
  return [`update public.${name} set (${set}) = (select ${set.map((c) => `n.${c}`)} from jsonb_populate_record(null::public.${name}, $1::jsonb) n)${filter} returning ${row}`, params];
}
/** Runs something in the database as the signed-in person. */
const as = ({ user, aal } = {}, run) =>
  db.transaction(async (tx) => {
    const claims = user ? { sub: user.id, role: 'authenticated', aal } : {};
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`);
    return run(tx);
  });
async function rest(req, url, body, session, res) {
  const [query, params] = toSql(req.method === 'HEAD' ? 'GET' : req.method, url.pathname, url.searchParams, body);
  if (req.headers.prefer?.includes('count=exact')) {
    const every = `select count(*) from (${query.replace(/ limit \d+$/, '')}) q`;
    const [{ count }] = await as(session, async (tx) => (await tx.query(every, params)).rows);
    res.setHeader('content-range', `*/${count}`);
    if (req.method === 'HEAD') return;
  }
  const rows = await as(session, async (tx) => (await tx.query(query, params)).rows.map((r) => r.row));
  const rpc = url.pathname.match(/rpc\/(\w+)/)?.[1];
  if (rpc) return (await db.query('select proretset from pg_proc where oid = $1::regproc', [`public.${rpc}`])).rows[0].proretset ? rows : rows[0];
  if (!req.headers.accept?.includes('vnd.pgrst.object')) return rows;
  if (rows.length === 1) return rows[0];
  throw Object.assign(new Error('not exactly one row'), { code: 'PGRST116', details: `The result contains ${rows.length} rows` });
}

// File storage: the rules in storage.objects decide, as in the real service; the contents stay in memory.
const files = new Map(); // bucket/path -> { contents, type }
const tickets = new Map(); // signed address -> { file, kind, until }
async function storage(req, url, raw, session) {
  const refuse = (status, message) => ({ status, data: { statusCode: String(status), error: message, message } });
  const [, action, bucket, path] = url.pathname.match(/^\/storage\/v1\/object\/(upload\/sign|sign)\/(documents|photos)\/(.+)$/) ?? [];
  const file = `${bucket}/${path}`;
  const ticket = tickets.get(url.searchParams.get('token'));
  const valid = (kind) => ticket?.kind === kind && ticket.file === file && ticket.until > Date.now();
  const sign = (kind, seconds) => {
    const token = randomUUID();
    tickets.set(token, { file, kind, until: Date.now() + seconds * 1000 });
    return `/object/${kind}/${file}?token=${token}`;
  };
  const add = 'insert into storage.objects (bucket_id, name, metadata) values ($1, $2, $3)';
  if (req.method === 'POST' && action === 'upload/sign') {
    const undo = new Error('undo');
    try {
      await as(session, async (tx) => {
        await tx.query(add, [bucket, path, null]);
        throw undo;
      });
    } catch (e) {
      if (e !== undo) return refuse(e.code === '42501' ? 403 : 400, e.message);
    }
    return { status: 200, data: { url: sign(action, 7200) } };
  }
  if (req.method === 'PUT' && action === 'upload/sign') {
    if (!valid(action)) return refuse(400, 'InvalidJWT');
    if (files.has(file)) return refuse(409, 'Duplicate');
    const { rows } = await db.query('select * from storage.buckets where id = $1', [bucket]);
    if (raw.length > rows[0].file_size_limit) return refuse(413, 'Payload too large');
    const mimetype = req.headers['content-type'];
    if (!rows[0].allowed_mime_types.includes(mimetype)) return refuse(415, 'invalid_mime_type');
    await db.query(add, [bucket, path, JSON.stringify({ size: raw.length, mimetype })]);
    files.set(file, { contents: raw, type: mimetype });
    return { status: 200, data: { Key: path } };
  }
  if (req.method === 'POST' && action === 'sign') {
    const { rows } = await as(session, (tx) => tx.query('select 1 from storage.objects where bucket_id = $1 and name = $2', [bucket, path]));
    return rows.length ? { status: 200, data: { signedURL: sign(action, JSON.parse(raw).expiresIn) } } : refuse(400, 'not_found');
  }
  if (req.method === 'GET' && action === 'sign') return valid(action) ? { status: 200, file: files.get(file) } : refuse(400, 'InvalidJWT');
  if (req.method === 'DELETE' && url.pathname === '/storage/v1/object/documents') {
    const { rows } = await as(session, (tx) => tx.query("delete from storage.objects where bucket_id = 'documents' and name = any($1) returning name", [JSON.parse(raw).prefixes]));
    for (const { name } of rows) files.delete(`documents/${name}`);
    return { status: 200, data: rows };
  }
  return refuse(404, 'not supported here');
}

const users = new Map();
const sessions = new Map(); // refresh token -> { user, id }
const renewals = new Map(); // used refresh token -> { answer, until }
const codes = new Map();
const mail = new Map();

const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
function token(user, session, seconds, aal) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, session_id: session, role: 'authenticated', aal, iat: now, exp: now + seconds })}`;
  return `${body}.${createHmac('sha256', 'test').update(body).digest('base64url')}`;
}
const view = ({ id, email, name, factor }) => ({ factors: factor ? [{ id: factor.id, status: factor.status, factor_type: 'totp' }] : [], id, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: { full_name: name }, created_at: new Date().toISOString() });
// Addresses starting with "short-" first get a session that is about to expire; renewed ones last an hour.
function open(user, renewed = false, aal = 'aal1') {
  const seconds = user.email.startsWith('short-') && !renewed ? 5 : 3600;
  const id = randomUUID();
  const refresh_token = randomUUID();
  sessions.set(refresh_token, { user, id, aal });
  return { access_token: token(user, id, seconds, aal), refresh_token, token_type: 'bearer', expires_in: seconds, expires_at: Math.floor(Date.now() / 1000) + seconds, user: view(user) };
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
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks);
  if (url.pathname.startsWith('/storage/v1/')) {
    // The browser sends and fetches files itself, from another address than the site's.
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method === 'OPTIONS') return res.writeHead(204, headers).end();
    const { status, data, file } = await storage(req, url, raw, current(req));
    if (!file) return res.writeHead(status, { ...headers, 'content-type': 'application/json' }).end(JSON.stringify(data));
    const name = url.searchParams.get('download');
    const shown = name === null ? 'inline' : `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
    return res.writeHead(200, { ...headers, 'content-type': file.type, 'content-disposition': shown }).end(file.contents);
  }
  const body = raw.length ? JSON.parse(raw) : {};
  const reply = (status, data) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(data === undefined ? '' : JSON.stringify(data));
  };
  const fail = (status, error_code) => reply(status, { code: status, error_code, msg: error_code });
  const route = `${req.method} ${url.pathname}`;

  if (route === 'POST /_sql') {
    const { affectedRows } = await db.query(body.query, body.params);
    return reply(affectedRows || /^(create|drop) /.test(body.query) ? 200 : 400, { affectedRows });
  }
  if (route === 'POST /_outage') {
    users.get(body.email).outage = body.part;
    return reply(200, {});
  }
  if (route === 'GET /auth/v1/health') return reply(200, {});
  if (route === 'GET /_mail') return reply(200, { link: mail.get(url.searchParams.get('email')) ?? null });
  if (route === 'POST /auth/v1/signup') {
    const known = users.get(body.email);
    // Like the real service: a known address gets an ordinary-looking answer and no email.
    if (known) return reply(200, view({ ...known, id: randomUUID() }));
    const user = { id: randomUUID(), email: body.email, password: body.password, name: body.data.full_name, confirmed: false };
    users.set(user.email, user);
    await db.query('insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, null, $3)', [user.id, user.email, JSON.stringify(body.data)]);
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
      await db.query('update auth.users set email_confirmed_at = now() where id = $1', [user.id]);
      return reply(200, open(user));
    }
    // Pages loaded ahead can bring the same token at the same moment. The real service accepts a used token
    // for 10 more seconds; here it is 3, so that a test need not wait long to see that a new one was saved.
    const earlier = renewals.get(body.refresh_token);
    if (earlier && earlier.until > Date.now() && sessions.has(earlier.answer.refresh_token)) return reply(200, earlier.answer);
    const old = sessions.get(body.refresh_token);
    if (!old) return fail(400, 'refresh_token_not_found');
    sessions.delete(body.refresh_token);
    const answer = open(old.user, true, old.user.factor?.status === 'verified' ? old.aal : 'aal1');
    renewals.set(body.refresh_token, { answer, until: Date.now() + 3000 });
    return reply(200, answer);
  }

  const session = current(req);
  if (session?.user.outage === 'auth' && url.pathname.startsWith('/auth/')) return fail(503, 'unavailable');
  if (session?.user.outage === 'data' && url.pathname.startsWith('/rest/')) return reply(500, { code: 'XX000', message: 'deliberate', details: null, hint: null });
  if (route === 'GET /auth/v1/user') return session ? reply(200, view(session.user)) : fail(403, 'session_not_found');
  if (route === 'PUT /auth/v1/user') {
    if (!session) return fail(403, 'session_not_found');
    if (session.user.factor?.status === 'verified' && session.aal !== 'aal2') return fail(401, 'insufficient_aal');
    if (session.user.password === body.password) return fail(422, 'same_password');
    session.user.password = body.password;
    return reply(200, view(session.user));
  }
  const [, factorId, step] = url.pathname.match(/^\/auth\/v1\/factors(?:\/([^/]+))?(?:\/(challenge|verify))?$/) ?? [];
  if (url.pathname.startsWith('/auth/v1/factors')) {
    if (!session) return fail(403, 'session_not_found');
    const { user } = session;
    if (req.method === 'POST' && !factorId) {
      if (user.factor) return fail(422, 'mfa_factor_name_conflict');
      const secret = Array.from({ length: 32 }, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[randomInt(32)]).join('');
      user.factor = { id: randomUUID(), status: 'unverified', secret };
      await db.query('insert into auth.mfa_factors (id, user_id, status) values ($1, $2, $3)', [user.factor.id, user.id, 'unverified']);
      const qr_code = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M1 1h3v3H1zM6 6h3v3H6z"/></svg>';
      return reply(200, { id: user.factor.id, type: 'totp', friendly_name: body.friendly_name, totp: { qr_code, secret, uri: `otpauth://totp/x?secret=${secret}` } });
    }
    const { factor } = user;
    if (factor?.id !== factorId) return fail(404, 'mfa_factor_not_found');
    if (step === 'challenge') return reply(200, { id: randomUUID(), type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 });
    if (step === 'verify') {
      if (![-1, 0, 1].some((shift) => totp(factor.secret, shift) === body.code)) return fail(422, 'mfa_verification_failed');
      // The first verification ends all other sessions; every one replaces the current.
      for (const [key, s] of sessions) if (s.user === user && (s.id === session.id || factor.status !== 'verified')) sessions.delete(key);
      factor.status = 'verified';
      await db.query("update auth.mfa_factors set status = 'verified' where id = $1", [factor.id]);
      return reply(200, open(user, true, 'aal2'));
    }
    if (req.method === 'DELETE') {
      if (factor.status === 'verified' && session.aal !== 'aal2') return fail(401, 'insufficient_aal');
      user.factor = undefined;
      await db.query('delete from auth.mfa_factors where id = $1', [factor.id]);
      return reply(200, { id: factor.id });
    }
  }
  if (route === 'POST /auth/v1/logout') {
    const others = url.searchParams.get('scope') === 'others';
    for (const [key, s] of sessions) if (session && s.user === session.user && (s.id === session.id) !== others) sessions.delete(key);
    return reply(204);
  }
  if (url.pathname.startsWith('/rest/v1/')) {
    try {
      return reply(200, await rest(req, url, body, session, res));
    } catch (e) {
      if (!['42501', '23503', '23505', '23514', '22023', 'PGRST116'].includes(e.code)) console.error(route, e.code, e.message);
      return reply(e.code === '42501' ? 403 : e.code === 'PGRST116' ? 406 : 400, { code: e.code, message: e.message, details: e.details ?? null, hint: null });
    }
  }
  if (route === 'GET /') return reply(200, {});
  reply(404, { msg: route });
}).listen(3199, () => console.log('fake supabase on 3199'));
