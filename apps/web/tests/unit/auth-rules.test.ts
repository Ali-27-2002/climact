import { describe, expect, it } from 'vitest';
import { forms, problemOf, readCode, revealsAccount, safeNext } from '../../src/lib/auth-rules';

describe('passwords', () => {
  const ok = (password: string) => forms.reset.safeParse({ password }).success;
  it('needs 10 characters', () => {
    expect(ok('123456789')).toBe(false);
    expect(ok('1234567890')).toBe(true);
  });
  it('refuses what the hash would silently cut off, counted in bytes', () => {
    expect(ok('a'.repeat(72))).toBe(true);
    expect(ok('a'.repeat(73))).toBe(false);
    expect(ok('ا'.repeat(37))).toBe(false);
  });
});

it('tidies the email address', () => {
  expect(forms.forgot.parse({ email: '  Sara@Example.TEST ' }).email).toBe('sara@example.test');
  expect(forms.forgot.safeParse({ email: 'sara@' }).success).toBe(false);
});

it('hides answers that would reveal an account', () => {
  expect(revealsAccount({ code: 'user_already_exists' })).toBe(true);
  expect(revealsAccount({ code: 'over_email_send_rate_limit' })).toBe(true);
  expect(revealsAccount({ code: 'over_request_rate_limit' })).toBe(false);
});

it('explains a failure without guessing', () => {
  expect(problemOf({ code: 'invalid_credentials', status: 400 })).toBe('credentials');
  expect(problemOf({ code: 'over_request_rate_limit', status: 429 })).toBe('tooMany');
  expect(problemOf({ status: 0 })).toBe('unavailable');
});

it('follows only links to its own pages', () => {
  expect(safeNext('/en/reset-password')).toBe('/en/reset-password');
  expect(safeNext(`/ar/invite/${'a-_1'.repeat(10)}abc`)).toContain('/invite/');
  expect(safeNext(null, '/en/account')).toBe('/en/account');
  for (const bad of [null, '/ar/invite/../../x', '//evil.test', 'https://evil.test/ar/account', '/ar/account/../..', '/fr/account', '/ar/account\n'])
    expect(safeNext(bad)).toBe('/ar/account');
});

it('reads codes typed with any digits', () => {
  expect(readCode('123 456')).toBe('123456');
  expect(readCode('٠١٢٣٤٥')).toBe('012345');
  expect(readCode('۶۷۸۹۰۱')).toBe('678901');
  for (const bad of ['12345', '1234567', 'abcdef', null]) expect(readCode(bad)).toBeNull();
});
