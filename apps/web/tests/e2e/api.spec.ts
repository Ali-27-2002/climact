import { randomUUID } from 'node:crypto';
import { fieldWork, photoReply, sentWork } from '@climact/core';
import { expect, type Page, test } from '@playwright/test';
import { createOrganization, createProject, joinOrganization, joinProject, messages, publish, q, register, sql, type User } from './helpers';

/** Signs in as the phone does: with the sign-in service itself, not through the website. */
async function tokenFor(page: Page, { email, password }: User) {
  const reply = await page.request.post('http://localhost:3199/auth/v1/token?grant_type=password', { data: { email, password } });
  return (await reply.json()).access_token as string;
}
const ask = (page: Page, path: string, token?: string, language = 'ar') =>
  page.request.get(`/api/v1/${path}`, { headers: { 'accept-language': language, ...(token && { authorization: `Bearer ${token}` }) } });
const download = async (page: Page, token: string) => {
  const reply = await ask(page, 'projects', token);
  expect(reply.status()).toBe(200);
  expect(reply.headers()['cache-control']).toContain('no-store');
  return fieldWork.parse(await reply.json());
};
const id = (project: string) => project.split('/').at(-1)!;
const addSites = (page: Page, project: string, prefix: string, count: number, more = '') =>
  sql(
    page,
    `insert into public.sites (organization_id, project_id, code, name, geom, location_sensitivity, archived_at)
     select organization_id, id, $2 || n, 'Site ' || n, extensions.st_geomfromtext('POINT(47 31)', 4326),
            ${more === 'restricted' ? "'restricted'" : "'normal'"}, ${more === 'archived' ? 'now()' : 'null'}
     from public.projects, generate_series(1, $3::int) n where id = $1::uuid`,
    [id(project), prefix, String(count)],
  );

test('the phone receives what each person may see, and nothing of others', async ({ browser }) => {
  test.setTimeout(180_000);
  const person = async () => {
    const page = await (await browser.newContext()).newPage();
    const user = await register(page);
    return { page, user };
  };
  const [owner, collector, viewer, stranger] = [await person(), await person(), await person(), await person()];
  const { page } = owner;
  const slug = await createOrganization(page, 'Green Tigris');
  const marshes = await createProject(page, slug, 'M-1', 'Marshes');
  const hidden = await createProject(page, slug, 'M-2', 'Not for the team');
  const closed = await createProject(page, slug, 'M-3', 'Archived');
  await sql(page, "update public.projects set status = 'archived' where id = $1::uuid", [id(closed)]);
  for (const [{ user }, role] of [[collector, 'collector'], [viewer, 'viewer']] as const) {
    await joinOrganization(page, slug, user.email);
    await joinProject(page, marshes, user.email, role);
  }
  await addSites(page, marshes, 'S', 1001); // one more than the database gives at once
  await addSites(page, marshes, 'R', 1, 'restricted');
  await addSites(page, marshes, 'A', 1, 'archived');
  const form = await publish(page, marshes, [q('q1', 'text', 'First wording')]);
  await publish(page, marshes, [q('q1', 'text', 'Second wording')], 2, id(form));
  await sql(
    page,
    `insert into public.form_versions (organization_id, project_id, form_id, version, definition)
     select organization_id, id, $2::uuid, 3, '{"next": 1, "questions": []}' from public.projects where id = $1::uuid`,
    [id(marshes), id(form)],
  );
  const elsewhere = await createOrganization(stranger.page, 'Other people');
  await createProject(stranger.page, elsewhere, 'X-1', 'Elsewhere');

  const forCollector = await download(page, await tokenFor(page, collector.user));
  expect(forCollector.organizations).toMatchObject([{ name: 'Green Tigris', blocked: null }]);
  expect(forCollector.projects.map(({ code }) => code)).toEqual(['M-1']);
  const [project] = forCollector.projects;
  expect(project!.sites).toHaveLength(1002);
  expect(new Set(project!.sites.map((site) => site.id)).size).toBe(1002);
  expect(project!.sites.map(({ code }) => code)).not.toContain('A1');
  expect(project!.sites.slice(0, 3).map(({ code }) => code)).toEqual(['R1', 'S1', 'S2']);
  expect(JSON.stringify(forCollector)).not.toMatch(/geom|coordinates/);
  expect(project!.forms).toMatchObject([{ id: id(form), version: 2 }]); // the draft is not offered

  const forViewer = await download(page, await tokenFor(page, viewer.user));
  expect(forViewer.projects[0]!.sites.map(({ code }) => code)).not.toContain('R1');
  expect(forViewer.projects[0]!.forms).toEqual([]);

  const ownerToken = await tokenFor(page, owner.user);
  const forOwner = await download(page, ownerToken);
  expect(forOwner.projects.map(({ code }) => code)).toEqual(['M-1', 'M-2']);
  expect(forOwner.projects[0]!.forms).toMatchObject([{ version: 2 }]); // the owner could read the draft
  expect(forOwner.projects[1]!.id).toBe(id(hidden));

  const questions = `form-versions/${project!.forms[0]!.version_id}`;
  const asked = await ask(page, questions, await tokenFor(page, collector.user));
  expect(asked.status()).toBe(200);
  expect(await asked.json()).toMatchObject({ definition: { questions: [{ label: { ar: 'Second wording' } }] } });
  for (const { user } of [viewer, stranger]) expect((await ask(page, questions, await tokenFor(page, user))).status()).toBe(404);
  expect((await ask(page, 'form-versions/1', ownerToken)).status()).toBe(404);
  const forStranger = await download(page, await tokenFor(page, stranger.user));
  expect(forStranger.projects.map(({ code }) => code)).toEqual(['X-1']);

  // Taken off the project: the next answer no longer lists it.
  await sql(page, 'delete from public.project_members where project_id = $1::uuid and user_id = (select id from auth.users where email = $2)', [id(marshes), collector.user.email]);
  expect((await download(page, await tokenFor(page, collector.user))).projects).toEqual([]);

  for (const [change, blocked] of [["require_mfa = true", 'mfa'], ["require_mfa = false, status = 'suspended'", 'suspended']] as const) {
    await sql(page, `update public.organizations set ${change} where slug = $1`, [slug]);
    expect(await download(page, ownerToken)).toMatchObject({ organizations: [{ blocked }], projects: [] });
  }
});

test('refusals tell the phone what to do, in the language it asks for', async ({ page }) => {
  const user = await register(page);
  // The website's own session is in the cookies of this page and does not count here.
  for (const [language, t] of [['ar', messages.ar], ['en-GB', messages.en]] as const) {
    const reply = await ask(page, 'projects', undefined, language);
    expect(reply.status()).toBe(401);
    expect(reply.headers()['content-type']).toBe('application/problem+json');
    expect(await reply.json()).toEqual({ code: 'signIn', title: t.api.signIn, status: 401, requestId: reply.headers()['x-request-id'] });
  }
  expect((await ask(page, 'projects', 'a.b.c')).status()).toBe(401);

  const token = await tokenFor(page, user);
  const outage = (part: string | null) => page.request.post('http://localhost:3199/_outage', { data: { email: user.email, part } });
  for (const part of ['data', 'auth']) {
    await outage(part);
    const reply = await ask(page, 'projects', token);
    expect(reply.status()).toBe(503); // never 401: the phone would believe the session has ended
    expect(await reply.json()).toMatchObject({ code: 'unavailable', title: messages.ar.api.unavailable });
  }
  await outage(null);

  // Whoever has an authenticator app must have used it; a password alone opens nothing.
  const auth = { authorization: `Bearer ${token}` };
  const factor = await (await page.request.post('http://localhost:3199/auth/v1/factors', { headers: auth, data: { friendly_name: 'x' } })).json();
  expect((await ask(page, 'projects', token)).status()).toBe(200); // not set up to the end
  const { totp } = await import('./totp.mjs');
  const passed = await page.request.post(`http://localhost:3199/auth/v1/factors/${factor.id}/verify`, { headers: auth, data: { code: totp(factor.totp.secret, 0) } });
  const reply = await ask(page, 'projects', await tokenFor(page, user));
  expect(reply.status()).toBe(403);
  expect(await reply.json()).toMatchObject({ code: 'secondStep' });
  expect((await ask(page, 'projects', (await passed.json()).access_token)).status()).toBe(200);
});

test('the phone sends answers and photos once, and learns what became of them', async ({ browser }) => {
  test.setTimeout(120_000);
  const person = async () => {
    const page = await (await browser.newContext()).newPage();
    const user = await register(page);
    return { page, user };
  };
  const [owner, collector, stranger] = [await person(), await person(), await person()];
  const { page } = owner;
  const slug = await createOrganization(page, 'Green Tigris');
  const project = await createProject(page, slug, 'M-1', 'Marshes');
  await joinOrganization(page, slug, collector.user.email);
  await joinProject(page, project, collector.user.email, 'collector');
  await publish(page, project, [q('q1', 'text', 'Water'), q('q2', 'photo', 'Picture'), q('q3', 'number', 'Depth', { max: '10' })]);
  const token = await tokenFor(page, collector.user);
  const version = (await download(page, token)).projects[0]!.forms[0]!.version_id;
  const post = async (path: string, data: object, as = token) => page.request.post(`/api/v1/sync/${path}`, { headers: { authorization: `Bearer ${as}` }, data });
  const [first, second, photo] = [randomUUID(), randomUUID(), randomUUID()];
  const of = (id: string, answers: unknown, more = {}) => ({ id, version, site: null, collected_at: '2026-12-01T08:00:00.000Z', corrects: null, answers, ...more });
  const send = async (...submissions: object[]) => (await (await post('submissions', { submissions })).json()).results.map(({ result }: { result: string }) => result);
  const sent = async () => sentWork.parse(await (await ask(page, 'submissions', token)).json()).submissions;

  // Each is decided on its own. An answer outside its limits is stored for the reviewer, because the phone has the only copy.
  const river = of(first, { q1: 'نهر', q2: [photo] });
  expect(await send(river, of(second, { q3: '300' }), of(randomUUID(), { q1: 5 }), of(randomUUID(), {}, { version: randomUUID() }), of(randomUUID(), {}, { site: randomUUID() }))).toEqual([
    'created', 'created', 'invalid', 'forbidden', 'site',
  ]);
  expect(await send(river)).toEqual(['duplicate']);
  expect(await send(of(first, { q1: 'بئر' }))).toEqual(['conflict']);
  expect((await post('submissions', { submissions: [] })).status()).toBe(400);
  expect(await (await post('submissions', { submissions: [river] }, await tokenFor(page, stranger.user))).json()).toMatchObject({ results: [{ result: 'forbidden' }] });

  const about = async (body: object, as = token) => photoReply.parse(await (await post('photos', body, as)).json());
  const name = { id: photo, submission: first, question: 'q2' };
  expect(await about({ ...name, id: randomUUID() })).toEqual({ state: 'refused' }); // the answers do not name it
  expect(await about(name, await tokenFor(page, stranger.user))).toEqual({ state: 'refused' });
  const where = await about(name);
  expect((await about(name)).state).toBe('send'); // asked again after a lost answer
  const put = await page.request.put((where as { url: string }).url, { headers: { 'content-type': 'image/jpeg' }, data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
  expect(put.ok()).toBe(true);
  expect(await about(name)).toEqual({ state: 'arrived' });
  expect(await about(name)).toEqual({ state: 'arrived' });

  expect((await sent()).map(({ id, status, answers }) => [id, status, answers])).toEqual(expect.arrayContaining([[first, 'submitted', null], [second, 'submitted', null]]));
  await sql(page, "update public.submissions set status = 'returned', review_note = 'أي نهر؟' where id = $1::uuid", [first]);
  expect((await sent()).find(({ id }) => id === first)).toMatchObject({ status: 'returned', note: 'أي نهر؟', revision: 1, answers: { q1: 'نهر', q2: [photo] } });
  expect(await send(of(first, { q1: 'الفرات', q2: [photo] }, { corrects: 1 }))).toEqual(['revised']);
  await sql(page, "update public.submissions set status = 'approved' where id = $1::uuid", [second]);
  expect(await about({ id: randomUUID(), submission: second, question: 'q2' })).toEqual({ state: 'refused' });
  expect((await sentWork.parse(await (await ask(page, 'submissions', await tokenFor(page, owner.user))).json())).submissions).toEqual([]); // only one's own

  // The reviewer sees it on the website, marked where it does not fit.
  await page.goto(`${project}/submissions/${first}`);
  await expect(page.getByText('الفرات')).toBeVisible();
});
