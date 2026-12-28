import ar from '@climact/i18n/ar.json';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { BackHandler, I18nManager } from 'react-native';
import { App } from '../src/app';
import { phone } from './fakes/phone';

jest.mock('expo-sqlite', () => jest.requireActual('./fakes/phone').sqlite);
jest.mock('expo-secure-store', () => jest.requireActual('./fakes/phone').secureStore);
jest.mock('expo-crypto', () => ({ getRandomBytesAsync: async (size: number) => jest.requireActual('node:crypto').randomBytes(size) }));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'ar' }] }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

// The real Supabase client runs; only the network is imitated.
type Reply = { status: number; body: object | string } | 'offline';
let replies: Record<string, Reply>;
const calls: string[] = [];
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: '11111111-1111-4111-8111-111111111111', email: 'sara@example.com', aud: 'authenticated', factors: [] as object[] };
const session = (seconds = 3600) => {
  const exp = Math.floor(Date.now() / 1000) + seconds;
  return { access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp, aal: 'aal1' })}.c2ln`, token_type: 'bearer', expires_in: seconds, expires_at: exp, refresh_token: 'r', user };
};
const work = {
  organizations: [{ id: '22222222-2222-4222-8222-222222222222', name: 'Green Tigris', name_ar: 'دجلة الخضراء', timezone: 'Asia/Baghdad', blocked: null as string | null }],
  projects: [
    {
      id: '33333333-3333-4333-8333-333333333333', organization_id: '22222222-2222-4222-8222-222222222222', code: 'M-1', name: 'Marshes', name_ar: 'الأهوار',
      sites: [{ id: '44444444-4444-4444-8444-444444444444', code: 'S-1', name: 'North marsh', name_ar: null }],
      forms: [{ id: '55555555-5555-4555-8555-555555555555', name: 'Water', name_ar: 'جودة الماء', version_id: '66666666-6666-4666-8666-666666666666', version: 2, published_at: '2026-12-01T08:00:00+00:00' }],
    },
  ],
};
const questions = '/api/v1/form-versions/66666666-6666-4666-8666-666666666666';
const option = (key: string, text: string) => ({ key, label: { ar: text, en: '' } });
const definition = {
  next: 4,
  questions: [{ key: 'q1', type: 'single', label: { ar: 'مصدر الماء', en: '' }, required: true, personal: false, min: '', max: '', options: [option('o2', 'نهر'), option('o3', 'بئر')], showIf: null }],
};
const factor = { id: 'f1', factor_type: 'totp', status: 'verified' };

beforeEach(() => {
  phone.reset();
  calls.length = 0;
  Object.defineProperty(I18nManager, 'isRTL', { value: true, configurable: true, writable: true });
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
  process.env.EXPO_PUBLIC_SITE_URL = 'https://example.org';
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  replies = { '/token': { status: 200, body: session() }, '/user': { status: 200, body: user }, '/logout': { status: 204, body: {} },
    '/api/v1/projects': { status: 200, body: work }, [questions]: { status: 200, body: { id: work.projects[0]!.forms[0]!.version_id, definition } } };
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname.replace('/auth/v1', '');
    calls.push(path);
    const reply = replies[path];
    if (!reply || reply === 'offline') throw new TypeError('Network request failed');
    return new Response(reply.status === 204 ? null : typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' } });
  }) as typeof fetch;
});

const refusal = (status: number, code: string): Reply => ({ status, body: { code, title: 'x', status, requestId: 'r' } });
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
async function signIn(email = 'sara@example.com', password = 'a long password') {
  await fireEvent.changeText(await screen.findByLabelText(ar.auth.fields.email), email);
  await fireEvent.changeText(screen.getByLabelText(ar.auth.fields.password), password);
  await press(ar.auth.signIn.submit);
}

it('refuses to open, and offers no sign-in, when the build does not encrypt', async () => {
  phone.hasCipher = false;
  await render(<App />);
  expect(await screen.findByText(ar.mobile.failed.notEncrypted)).toBeOnTheScreen();
  expect(screen.queryByLabelText(ar.auth.fields.email)).toBeNull();
  expect(phone.tables()).toEqual([]);
  expect(calls).toEqual([]);
});

it('signs in, and opens without a connection after a restart', async () => {
  const first = await render(<App />);
  await signIn();
  expect(await screen.findByText(/sara@example\.com/)).toBeOnTheScreen();
  await first.unmount();

  replies = {};
  await render(<App />);
  expect(await screen.findByText(/sara@example\.com/)).toBeOnTheScreen();
  expect(screen.queryByText(ar.mobile.signInAgain)).toBeNull();
});

it('stays open with an expired session and no connection', async () => {
  replies['/token'] = { status: 200, body: session(-60) };
  const first = await render(<App />);
  await signIn();
  await screen.findByText(/sara@example\.com/);
  await first.unmount();
  replies = {};
  await render(<App />);
  expect(await screen.findByText(/sara@example\.com/)).toBeOnTheScreen();
  expect(screen.queryByText(ar.mobile.signInAgain)).toBeNull();
});

it('asks to sign in again when the server has ended the session, and keeps the address', async () => {
  await render(<App />);
  await signIn();
  await screen.findByText('الأهوار');
  await screen.unmount();
  replies['/api/v1/projects'] = refusal(401, 'signIn');
  await render(<App />);
  expect(await screen.findByText(ar.mobile.signInAgain)).toBeOnTheScreen();
  expect(screen.getByText('الأهوار')).toBeOnTheScreen(); // work goes on
  await press(ar.mobile.signInButton);
  expect((await screen.findByLabelText(ar.auth.fields.email)).props.value).toBe('sara@example.com');
});

it.each([
  ['a wrong password', { status: 400, body: { code: 'invalid_credentials', message: 'x' } } as Reply, ar.auth.problems.credentials],
  ['too many attempts', { status: 429, body: { code: 'over_request_rate_limit', message: 'x' } } as Reply, ar.auth.problems.tooMany],
  ['no connection', 'offline' as Reply, ar.mobile.offline],
])('explains %s', async (_, reply, message) => {
  replies['/token'] = reply;
  await render(<App />);
  await signIn();
  expect(await screen.findByText(message)).toBeOnTheScreen();
});

it('checks the address before asking the server', async () => {
  await render(<App />);
  await signIn('sara');
  expect(await screen.findByText(ar.auth.invalid.email)).toBeOnTheScreen();
  expect(calls).not.toContain('/token');
});

describe('two-step sign-in', () => {
  beforeEach(() => {
    replies['/token'] = { status: 200, body: { ...session(), user: { ...user, factors: [factor] } } };
    replies['/factors/f1/challenge'] = { status: 200, body: { id: 'c1', type: 'totp', expires_at: 9999999999 } };
    replies['/factors/f1/verify'] = { status: 200, body: session() };
  });

  it('asks for the code, also typed in Arabic digits', async () => {
    await render(<App />);
    await signIn();
    await fireEvent.changeText(await screen.findByLabelText(ar.twoStep.code), '١٢٣٤٥٦');
    await press(ar.twoStep.continue);
    expect(await screen.findByText(/sara@example\.com/)).toBeOnTheScreen();
    expect(calls).toContain('/factors/f1/verify');
  });

  it('does not count the password alone as signed in after a restart', async () => {
    const first = await render(<App />);
    await signIn();
    await screen.findByLabelText(ar.twoStep.code);
    await first.unmount();
    await render(<App />);
    expect(await screen.findByLabelText(ar.auth.fields.password)).toBeOnTheScreen();
  });

  it('explains a wrong code', async () => {
    replies['/factors/f1/verify'] = { status: 422, body: { code: 'mfa_verification_failed', message: 'x' } };
    await render(<App />);
    await signIn();
    await fireEvent.changeText(await screen.findByLabelText(ar.twoStep.code), '123456');
    await press(ar.twoStep.continue);
    expect(await screen.findByText(ar.auth.problems.code)).toBeOnTheScreen();
  });
});

it('forgets the person on signing out, also without a connection', async () => {
  await render(<App />);
  await signIn();
  await screen.findByText(/sara@example\.com/);
  replies = {};
  await press(ar.auth.account.signOut);
  await screen.findByLabelText(ar.auth.fields.email);
  await waitFor(() => expect(phone.disk.file.prepare('select count(*) as n from kept').get()).toMatchObject({ n: 0 }));
});

describe('projects, sites and forms', () => {
  const start = async () => {
    await screen.unmount();
    calls.length = 0;
    await render(<App />);
  };
  const stored = (table: string) => phone.disk.file.prepare(`select count(*) as n from ${table}`).get()!.n;
  /** Until the update that began with the app is over. */
  const updated = () => screen.findByRole('button', { name: ar.mobile.update });
  const begin = async () => {
    await render(<App />);
    await signIn();
    await screen.findByText('الأهوار');
    await updated();
  };

  it('shows them, down to the questions, after a cold start without a connection', async () => {
    await begin();
    replies = {};
    await start();
    expect(await screen.findByText(ar.mobile.syncProblems.offline)).toBeOnTheScreen();
    expect(screen.getByText('M-1 · دجلة الخضراء')).toBeOnTheScreen();
    await press('الأهوار');
    expect(await screen.findByText('North marsh')).toBeOnTheScreen(); // has no Arabic name
    await press('جودة الماء');
    expect(await screen.findByText('مصدر الماء')).toBeOnTheScreen();
    expect(screen.getByText(/نهر · بئر/)).toBeOnTheScreen();
  });

  it('goes back one page at a time with the button of the phone', async () => {
    const pressed: (() => unknown)[] = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
      pressed.push(handler as () => unknown);
      return { remove: () => void pressed.splice(pressed.indexOf(handler as () => unknown), 1) };
    });
    await begin();
    expect(pressed).toHaveLength(0); // the first page leaves the app
    await press('الأهوار');
    await press('جودة الماء');
    await screen.findByText('مصدر الماء');
    await act(async () => void pressed.at(-1)!());
    expect(await screen.findByText('North marsh')).toBeOnTheScreen();
    await act(async () => void pressed.at(-1)!());
    expect(await screen.findByText(ar.projects.title)).toBeOnTheScreen();
    jest.restoreAllMocks();
  });

  it('asks as the signed-in person, and for the same questions only once', async () => {
    await begin();
    const sent = (global.fetch as jest.Mock).mock.calls.find(([url]) => String(url) === 'https://example.org/api/v1/projects')![1];
    expect(sent.headers).toMatchObject({ Authorization: expect.stringMatching(/^Bearer .+\..+\..+$/), 'Accept-Language': 'ar' });
    await start();
    await updated();
    expect(calls).toContain('/api/v1/projects');
    expect(calls).not.toContain(questions);
  });

  it('deletes a project that is no longer listed, with its questions', async () => {
    await begin();
    expect(stored('form_versions')).toBe(1);
    replies['/api/v1/projects'] = { status: 200, body: { ...work, projects: [] } };
    await start();
    expect(await screen.findByText(ar.projects.noneForYou)).toBeOnTheScreen();
    await updated();
    expect(screen.queryByText('الأهوار')).toBeNull();
    expect(stored('form_versions')).toBe(0);
    expect(JSON.stringify(phone.disk.file.prepare('select value from kept').all())).not.toContain('Marshes');
  });

  it('says why an organization shows no projects', async () => {
    replies['/api/v1/projects'] = { status: 200, body: { organizations: [{ ...work.organizations[0], blocked: 'mfa' }], projects: [] } };
    await render(<App />);
    await signIn();
    expect(await screen.findByText(ar.organizations.blocked.mfa)).toBeOnTheScreen();
  });

  it.each([
    ['the page of a network that wants a sign-in of its own', { status: 200, body: '<html>Welcome</html>' } as Reply, ar.mobile.syncProblems.unavailable],
    ['an answer of another shape', { status: 200, body: {} } as Reply, ar.mobile.syncProblems.unavailable],
    ['a server in trouble', refusal(503, 'unavailable'), ar.mobile.syncProblems.unavailable],
    ['a server that no longer serves this app', refusal(426, 'updateApp'), ar.mobile.syncProblems.updateApp],
  ])('loses nothing to %s', async (_, reply, message) => {
    await begin();
    replies['/api/v1/projects'] = reply;
    await start();
    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(screen.getByText('الأهوار')).toBeOnTheScreen();
    expect(stored('form_versions')).toBe(1);
  });

  it('fetches the questions later if the connection broke before them', async () => {
    const whole = replies[questions]!;
    replies[questions] = 'offline';
    await render(<App />);
    await signIn();
    await screen.findByText(ar.mobile.syncProblems.offline);
    await press('الأهوار');
    await press('جودة الماء');
    expect(await screen.findByText(ar.mobile.questionsMissing)).toBeOnTheScreen();
    replies[questions] = whole;
    await start();
    await updated();
    expect(stored('form_versions')).toBe(1);
  });

  it('says so when this app is too old for a form', async () => {
    const [question] = definition.questions;
    replies[questions] = { status: 200, body: { id: work.projects[0]!.forms[0]!.version_id, definition: { ...definition, questions: [{ ...question, type: 'hologram' }] } } };
    await begin();
    await press('الأهوار');
    await press('جودة الماء');
    expect(await screen.findByText(ar.mobile.questionsUnreadable)).toBeOnTheScreen();
  });

  it('shows another person nothing of the one before', async () => {
    await begin();
    replies['/api/v1/projects'] = refusal(401, 'signIn');
    await start();
    await screen.findByText(ar.mobile.signInAgain);
    await press(ar.mobile.signInButton);
    const other = { ...user, id: '99999999-9999-4999-8999-999999999999', email: 'omar@example.com' };
    replies['/token'] = { status: 200, body: { ...session(), user: other } };
    replies['/api/v1/projects'] = 'offline';
    await signIn('omar@example.com');
    expect(await screen.findByText(/omar@example\.com/)).toBeOnTheScreen();
    await updated();
    expect(screen.queryByText('الأهوار')).toBeNull();
    expect(stored('form_versions')).toBe(0);
  });

  it('stores nothing that arrives after signing out', async () => {
    let arrive = () => {};
    const network = global.fetch;
    const held = new Promise<void>((resolve) => (arrive = resolve));
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/api/v1/')) await held;
      return network(input, init);
    }) as typeof fetch;
    await render(<App />);
    await signIn();
    await screen.findByText(/sara@example\.com/);
    await press(ar.auth.account.signOut);
    await screen.findByLabelText(ar.auth.fields.password);
    await act(async () => arrive());
    await waitFor(() => expect(calls).toContain(questions));
    await act(async () => {});
    expect(stored('kept')).toBe(0);
    expect(stored('form_versions')).toBe(0);
  });
});
