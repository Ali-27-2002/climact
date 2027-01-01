import ar from '@climact/i18n/ar.json';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert, BackHandler, I18nManager } from 'react-native';
import { App } from '../src/app';
import { datePicker, phone } from './fakes/phone';

jest.mock('expo-sqlite', () => jest.requireActual('./fakes/phone').sqlite);
jest.mock('expo-secure-store', () => jest.requireActual('./fakes/phone').secureStore);
jest.mock('expo-crypto', () => jest.requireActual('./fakes/phone').crypto);
jest.mock('expo-image-picker', () => jest.requireActual('./fakes/phone').imagePicker);
jest.mock('expo-image-manipulator', () => jest.requireActual('./fakes/phone').imageManipulator);
jest.mock('expo-file-system', () => jest.requireActual('./fakes/phone').fileSystem);
jest.mock('expo-location', () => jest.requireActual('./fakes/phone').location);
jest.mock('@react-native-community/datetimepicker', () => jest.requireActual('./fakes/phone').datePicker);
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
    '/api/v1/submissions': { status: 200, body: { submissions: [] } }, '/api/v1/projects': { status: 200, body: work }, [questions]: { status: 200, body: { id: work.projects[0]!.forms[0]!.version_id, definition } } };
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
    await fireEvent.press(await screen.findByRole('button', { name: ar.submissions.fill }));
    expect(await screen.findByText('مصدر الماء')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'بئر' })).toBeOnTheScreen();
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
    await fireEvent.press(await screen.findByRole('button', { name: ar.submissions.fill }));
    await screen.findByText('مصدر الماء');
    await act(async () => void pressed.at(-1)!());
    expect(await screen.findByRole('button', { name: ar.submissions.fill })).toBeOnTheScreen();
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

describe('filling in without a connection', () => {
  const ask = (key: string, type: string, text: string, more: object = {}) => ({ key, type, label: { ar: text, en: '' }, required: false, personal: false, min: '', max: '', options: [], showIf: null, ...more });
  const whole = {
    next: 9,
    questions: [
      ask('q1', 'single', 'مصدر الماء', { required: true, options: [option('o2', 'نهر'), option('o3', 'بئر')] }),
      ask('q4', 'number', 'عمق البئر', { max: '100', showIf: { question: 'q1', operator: 'is', value: 'o3' } }),
      ask('q5', 'text', 'ملاحظات'),
      ask('q6', 'multiple', 'اللون', { options: [option('o7', 'صافٍ'), option('o8', 'عكر')] }),
      ask('q7', 'date', 'اليوم'),
      ask('q8', 'location', 'المكان'),
      ask('q9', 'photo', 'صورة الماء'),
    ],
  };
  const optional = (text: string) => `${text} (${ar.forms.optional})`;
  const rows = () => phone.disk.file.prepare('select state, site, answers, collected_at from submissions').all();
  const answers = () => JSON.parse(String(rows()[0]!.answers));
  const waitForButton = async (name: string) => fireEvent.press(await screen.findByRole('button', { name }));
  const restart = async () => {
    await screen.unmount(); // no farewell: as if the app was killed
    await render(<App />);
    await screen.findByRole('button', { name: ar.mobile.update });
  };
  /** Presses the button of the phone's own question. */
  const agree = async () => {
    const buttons = jest.mocked(Alert.alert).mock.calls.at(-1)![2]!;
    await act(async () => buttons.at(-1)!.onPress!());
  };
  beforeEach(async () => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    replies[questions] = { status: 200, body: { id: work.projects[0]!.forms[0]!.version_id, definition: whole } };
    await render(<App />);
    await signIn();
    await screen.findByText('الأهوار');
    await screen.findByRole('button', { name: ar.mobile.update });
    replies = {};
    await restart();
    await press('الأهوار');
    await press('جودة الماء');
    await waitForButton(ar.submissions.fill);
    await screen.findByText('مصدر الماء');
  });
  afterEach(() => jest.restoreAllMocks());

  it('takes every kind of answer, and keeps the finished form for sending', async () => {
    expect(screen.queryByLabelText(optional('عمق البئر'))).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'بئر' }));
    await fireEvent.changeText(await screen.findByLabelText(optional('عمق البئر')), '١٢٫٥');
    await fireEvent.press(screen.getByRole('checkbox', { name: 'صافٍ' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'عكر' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'صافٍ' }));
    await press(ar.mobile.chooseDate);
    await act(async () => datePicker.DateTimePickerAndroid.open.mock.calls.at(-1)![0].onValueChange({}, new Date(2026, 11, 5, 0, 30)));
    await press(ar.forms.place.locate);
    expect(await screen.findByText(/8/)).toBeOnTheScreen(); // 7.2 metres, rounded up
    phone.shots = ['ImagePicker/a'];
    await press(ar.mobile.photos.camera);
    await screen.findByLabelText('الصورة 1: صورة الماء');
    await press(ar.submissions.noSite);
    await fireEvent.press(await screen.findByRole('radio', { name: 'North marsh · S-1' }));
    await press(ar.mobile.finish);

    expect(await screen.findByText(new RegExp(ar.mobile.states.waiting))).toBeOnTheScreen();
    const photo = String(phone.disk.file.prepare('select id from photos').get()!.id);
    expect(rows()).toMatchObject([{ state: 'waiting', site: work.projects[0]!.sites[0]!.id, collected_at: expect.stringMatching(/^\d{4}-.*Z$/) }]);
    expect(answers()).toEqual({
      q1: 'o3', q4: '12.5', q6: ['o8'], q7: '2026-12-05', q9: [photo],
      q8: { latitude: '30.500000', longitude: '47.812346', accuracy: '8', source: 'device' },
    });
    expect(calls.filter((path) => path.includes('/rest/'))).toEqual([]);
    await restart();
    expect(screen.getByText(new RegExp(ar.mobile.states.waiting))).toBeOnTheScreen();
  });

  it('has everything after the app was killed during entry', async () => {
    await fireEvent.press(screen.getByRole('radio', { name: 'نهر' }));
    await fireEvent.changeText(screen.getByLabelText(optional('ملاحظات')), 'رائحة قوية');
    phone.shots = ['ImagePicker/a'];
    await press(ar.mobile.photos.library);
    await screen.findByLabelText('الصورة 1: صورة الماء');
    await restart();
    expect(screen.getByText(new RegExp(ar.mobile.states.draft))).toBeOnTheScreen();
    await press('جودة الماء');
    expect(await screen.findByDisplayValue('رائحة قوية')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'نهر' })).toBeChecked();
    expect(screen.getByLabelText('الصورة 1: صورة الماء')).toBeOnTheScreen();
  });

  it('leaves no empty draft behind', async () => {
    await press(ar.mobile.cancel);
    await screen.findByRole('button', { name: ar.submissions.fill });
    expect(rows()).toEqual([]);
  });

  it('does not finish with wrong or missing answers, and says which', async () => {
    await press(ar.mobile.finish);
    expect(await screen.findByText(ar.forms.answer.required)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: 'بئر' }));
    await fireEvent.changeText(await screen.findByLabelText(optional('عمق البئر')), '300');
    expect(await screen.findByText(new RegExp(ar.forms.answer.limits))).toBeOnTheScreen();
    expect(rows()).toMatchObject([{ state: 'draft' }]);
    // What was answered in a question that is hidden now goes neither to the reviewer nor stays in the way.
    await fireEvent.press(screen.getByRole('radio', { name: 'نهر' }));
    await press(ar.mobile.finish);
    await screen.findByText(new RegExp(ar.mobile.states.waiting));
    expect(answers()).toEqual({ q1: 'o2' });
  });

  it('says so when the phone cannot store an answer, and stores all of it when it can again', async () => {
    phone.writesLeft = 0;
    await fireEvent.press(screen.getByRole('radio', { name: 'نهر' }));
    expect(await screen.findByText(ar.mobile.notStored)).toBeOnTheScreen();
    await press(ar.mobile.finish);
    expect(rows()).toEqual([]);
    phone.writesLeft = Infinity;
    await fireEvent.changeText(screen.getByLabelText(optional('ملاحظات')), 'x');
    await waitFor(() => expect(screen.queryByText(ar.mobile.notStored)).toBeNull());
    expect(answers()).toEqual({ q1: 'o2', q5: 'x' });
  });

  it.each([
    ['refused', (): void => void (phone.place.granted = false)],
    ['off', (): void => void (phone.place.on = false)],
  ] as const)('leaves typing the coordinates when the location is %s', async (problem, prepare) => {
    prepare();
    await press(ar.forms.place.locate);
    expect(await screen.findByText(ar.mobile.place[problem])).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText(ar.forms.place.latitude), '30.1');
    await waitFor(() => expect(answers().q8).toEqual({ latitude: '30.1', longitude: '', accuracy: '', source: 'typed' }));
  });

  it('asks before a finished form is changed and before a draft is deleted', async () => {
    await fireEvent.press(screen.getByRole('radio', { name: 'نهر' }));
    await press(ar.mobile.finish);
    await waitForButton('جودة الماء');
    expect(rows()).toMatchObject([{ state: 'waiting' }]); // asked, not done
    await agree();
    expect(await screen.findByRole('radio', { name: 'نهر' })).toBeChecked();
    expect(rows()).toMatchObject([{ state: 'draft' }]);
    await press(ar.mobile.cancel);
    await waitForButton(ar.mobile.discard);
    expect(rows()).toHaveLength(1);
    await agree();
    await waitFor(() => expect(rows()).toEqual([]));
    expect(screen.queryByText(ar.mobile.unsent)).toBeNull();
  });

  it('keeps unsent answers through signing out, refuses another person, and gives them back with their questions', async () => {
    await fireEvent.press(screen.getByRole('radio', { name: 'نهر' }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    await restart();
    await press(ar.auth.account.signOut);
    expect(screen.queryByLabelText(ar.auth.fields.password)).toBeNull(); // asked, not done
    await agree();
    const other = { ...user, id: '99999999-9999-4999-8999-999999999999', email: 'omar@example.com' };
    replies = { '/token': { status: 200, body: { ...session(), user: other } } };
    await signIn('omar@example.com');
    expect(await screen.findByText(ar.mobile.otherPerson)).toBeOnTheScreen();
    expect(JSON.stringify(phone.disk.file.prepare('select * from kept').all())).not.toContain('omar');

    replies = { '/token': { status: 200, body: session() }, '/api/v1/submissions': { status: 200, body: { submissions: [] } }, '/api/v1/projects': { status: 200, body: { ...work, projects: [] } } }; // the project is closed meanwhile
    await signIn();
    await screen.findByText(ar.projects.noneForYou);
    await press('جودة الماء');
    expect(await screen.findByRole('radio', { name: 'نهر' })).toBeChecked();
    await press(ar.mobile.finish);
    expect(await screen.findByText(new RegExp(ar.mobile.states.waiting))).toBeOnTheScreen();
  });

  it('sends a finished form when the connection is back, and opens a returned one for correction', async () => {
    await fireEvent.press(screen.getByRole('radio', { name: 'نهر' }));
    await press(ar.mobile.finish);
    await screen.findByText(new RegExp(ar.mobile.states.waiting));
    const { id } = phone.disk.file.prepare('select id from submissions').get() as { id: string };
    const sent = {
      id, project_id: work.projects[0]!.id, form_id: work.projects[0]!.forms[0]!.id, version_id: work.projects[0]!.forms[0]!.version_id, name: 'Water', name_ar: 'جودة الماء',
      status: 'returned', revision: 1, note: 'أي نهر؟', collected_at: '2026-12-01T08:00:00Z', site: null, answers: { q1: 'o2', q9: ['77777777-7777-4777-8777-777777777777'] },
    };
    replies = {
      '/token': { status: 200, body: session() }, '/api/v1/projects': { status: 200, body: work }, '/api/v1/submissions': { status: 200, body: { submissions: [sent] } },
      '/api/v1/sync/submissions': { status: 200, body: { results: [{ id, result: 'created' }] } },
    };
    await restart();
    expect(rows()).toEqual([]);
    expect(screen.queryByText(ar.mobile.unsent)).toBeNull();
    expect(await screen.findByText(/أي نهر؟/)).toBeOnTheScreen();
    await press('جودة الماء');
    expect(await screen.findByRole('radio', { name: 'نهر' })).toBeChecked();
    expect(screen.getByText(ar.mobile.photos.sent)).toBeOnTheScreen(); // the picture itself is on the website only
    await press(ar.mobile.photos.removeOne.replace('{number}', '1'));
    await waitFor(() => expect(screen.queryByText(ar.mobile.photos.sent)).toBeNull());
    expect(phone.disk.file.prepare('select state, corrects, answers from submissions').get()).toMatchObject({ state: 'draft', corrects: 1 });
    await waitFor(() => expect(answers()).toEqual({ q1: 'o2', q9: [] }));
  });
});
