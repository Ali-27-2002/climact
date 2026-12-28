import ar from '@climact/i18n/ar.json';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { I18nManager } from 'react-native';
import { App } from '../src/app';
import { phone } from './fakes/phone';

jest.mock('expo-sqlite', () => jest.requireActual('./fakes/phone').sqlite);
jest.mock('expo-secure-store', () => jest.requireActual('./fakes/phone').secureStore);
jest.mock('expo-crypto', () => ({ getRandomBytesAsync: async (size: number) => jest.requireActual('node:crypto').randomBytes(size) }));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'ar' }] }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

// The real Supabase client runs; only the network is imitated.
type Reply = { status: number; body: object } | 'offline';
let replies: Record<string, Reply>;
const calls: string[] = [];
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: '11111111-1111-4111-8111-111111111111', email: 'sara@example.com', aud: 'authenticated', factors: [] as object[] };
const session = (seconds = 3600) => {
  const exp = Math.floor(Date.now() / 1000) + seconds;
  return { access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp, aal: 'aal1' })}.c2ln`, token_type: 'bearer', expires_in: seconds, expires_at: exp, refresh_token: 'r', user };
};
const factor = { id: 'f1', factor_type: 'totp', status: 'verified' };

beforeEach(() => {
  phone.reset();
  calls.length = 0;
  Object.defineProperty(I18nManager, 'isRTL', { value: true, configurable: true, writable: true });
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  replies = { '/token': { status: 200, body: session() }, '/user': { status: 200, body: user }, '/logout': { status: 204, body: {} } };
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname.replace('/auth/v1', '');
    calls.push(path);
    const reply = replies[path];
    if (!reply || reply === 'offline') throw new TypeError('Network request failed');
    return new Response(reply.status === 204 ? null : JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' } });
  }) as typeof fetch;
});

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
  replies['/user'] = { status: 403, body: { code: 'session_not_found', message: 'gone' } };
  await render(<App />);
  await signIn();
  await screen.findByText(/sara@example\.com/);
  await act(async () => {}); // nothing is asked until the app starts or comes to the front
  await screen.unmount();
  await render(<App />);
  expect(await screen.findByText(ar.mobile.signInAgain)).toBeOnTheScreen();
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
