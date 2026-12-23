import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import type { Question } from '@climact/forms';
import { expect, type Page } from '@playwright/test';
import ar from '@climact/i18n/ar.json' with { type: 'json' };
import en from '@climact/i18n/en.json' with { type: 'json' };

export type Locale = 'ar' | 'en';
export type User = { email: string; password: string };
export const messages = { ar, en };

export const newUser = (): User => ({ email: `${randomUUID()}@example.test`, password: randomUUID() });

export async function mailLink(page: Page, email: string) {
  const reply = await page.request.get('http://localhost:3199/_mail', { params: { email } });
  return (await reply.json()).link as string | null;
}
export async function signUp(page: Page, user: User, locale: Locale = 'ar') {
  const t = messages[locale].auth;
  await page.goto(`/${locale}/sign-up`);
  await page.getByLabel(t.fields.fullName).fill('سارة أحمد');
  await page.getByLabel(t.fields.email).fill(user.email);
  await page.getByLabel(t.fields.newPassword).fill(user.password);
  await page.getByRole('button', { name: t.signUp.submit }).click();
  await expect(page.getByRole('status')).toHaveText(t.signUp.sent);
}
export async function signIn(page: Page, user: User, locale: Locale = 'ar') {
  const t = messages[locale].auth;
  await page.goto(`/${locale}/sign-in`);
  await page.getByLabel(t.fields.email).fill(user.email);
  await page.getByLabel(t.fields.password).fill(user.password);
  await page.getByRole('button', { name: t.signIn.submit }).click();
}
/** A new, confirmed and signed-in person, on their account page. */
export async function register(page: Page, locale: Locale = 'ar') {
  const user = newUser();
  await signUp(page, user, locale);
  await page.goto((await mailLink(page, user.email))!);
  await expect(page).toHaveURL(new RegExp(`/${locale}/account$`));
  return user;
}
/** Changes the test database directly, for situations no page can create yet. */
export async function sql(page: Page, query: string, params: string[]) {
  const reply = await page.request.post('http://localhost:3199/_sql', { data: { query, params } });
  expect(reply.ok(), await reply.text()).toBe(true);
}
export async function createOrganization(page: Page, name: string, locale: Locale = 'ar') {
  const t = messages[locale].organizations;
  await page.goto(`/${locale}/organizations/new`);
  await page.getByLabel(t.fields.name, { exact: true }).fill(name);
  await page.getByRole('button', { name: t.create.submit }).click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/o/[a-z0-9-]+$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  return new URL(page.url()).pathname.split('/')[3]!;
}
export const projectUrl = /\/projects\/[0-9a-f-]{36}$/;
/** Returns the path of the new project. */
export async function createProject(page: Page, slug: string, code: string, name: string, locale: Locale = 'ar') {
  await page.goto(`/${locale}/o/${slug}/projects/new`);
  await page.locator('#code').fill(code);
  await page.locator('#name').fill(name);
  await page.getByRole('button', { name: messages[locale].projects.create.submit }).click();
  await expect(page).toHaveURL(projectUrl);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  return new URL(page.url()).pathname;
}
/** Puts a member of the organization on the team of a project, named by its path. */
export const joinProject = (page: Page, project: string, email: string, role: string) =>
  sql(
    page,
    `insert into public.project_members (organization_id, project_id, user_id, role)
     select p.organization_id, p.id, u.id, $3::public.project_role from public.projects p, auth.users u where p.id = $1::uuid and u.email = $2`,
    [project.split('/').at(-1)!, email, role],
  );
export const joinOrganization = (page: Page, slug: string, email: string, role = 'member') =>
  sql(
    page,
    `insert into public.organization_members (organization_id, user_id, role)
     select o.id, u.id, $3::public.org_role from public.organizations o, auth.users u where o.slug = $1 and u.email = $2`,
    [slug, email, role],
  );
/** Next.js may send a page's title a moment after the page itself, so the check waits for it. */
export async function expectAccessible(page: Page) {
  await expect(page).toHaveTitle(/\S/);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations).toEqual([]);
}
export const q = (key: string, type: Question['type'], text: string, part: Partial<Question> = {}): Question => ({
  key, type, label: { ar: text, en: '' }, required: false, personal: false, min: '', max: '', options: [], showIf: null, ...part,
});
/** Publishes a form directly; building one has its own test. Returns the form's path. */
export async function publish(page: Page, project: string, asked: Question[], version = 1, form: string = randomUUID()) {
  const id = project.split('/').at(-1)!;
  if (version === 1)
    await sql(page, "insert into public.forms (id, organization_id, project_id, name) select $1::uuid, organization_id, id, 'Water quality' from public.projects where id = $2::uuid", [form, id]);
  await sql(
    page,
    `insert into public.form_versions (organization_id, project_id, form_id, version, definition, name, published_at)
     select organization_id, id, $1::uuid, $3::int, $4::jsonb, 'Water quality', now() from public.projects where id = $2::uuid`,
    [form, id, String(version), JSON.stringify({ next: 20, questions: asked })],
  );
  return `${project}/forms/${form}`;
}
/** A real picture, wider than what is sent, made by the browser. */
export const picture = async (page: Page, colour: string) =>
  Buffer.from(
    (await page.evaluate((fill) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 3000, height: 1500 });
      const context = canvas.getContext('2d')!;
      context.fillStyle = fill;
      context.fillRect(0, 0, 3000, 1500);
      return canvas.toDataURL('image/png').split(',')[1]!;
    }, colour)),
    'base64',
  );
export const addPictures = async (page: Page, colours: string[]) =>
  page.getByLabel('Pictures', { exact: true }).setInputFiles(
    await Promise.all(colours.map(async (colour) => ({ name: `${colour}.png`, mimeType: 'image/png', buffer: await picture(page, colour) }))),
  );
