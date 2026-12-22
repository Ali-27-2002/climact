import { expect, test } from 'vitest';
import { describeError, organizationIn, requestIdIn, scrub } from '../../src/lib/log';

test('addresses, tokens and links never reach the log', () => {
  const token = 'aB3_'.repeat(10) + 'xyz';
  expect(scrub('no user sara@example.test here')).toBe('no user [email] here');
  expect(scrub('Key (email)=(سارة@example.test) exists')).toBe('Key (email)=([email]) exists');
  expect(scrub('bad eyJhbGciOi.eyJzdWIi.c2ln')).toBe('bad [secret]');
  expect(scrub('key sb_secret_abc123')).toBe('key [secret]');
  expect(scrub(`/ar/invite/${token}`)).toBe('/ar/invite/[secret]');
  expect(scrub('x '.repeat(500))).toHaveLength(300);
});

test('ids stay, so that a cause can be found', () => {
  const id = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
  expect(scrub(`row ${id}`)).toBe(`row ${id}`);
});

test('an error is told by name, message, code and place', () => {
  const error = Object.assign(new TypeError('no a@b.test'), { digest: '123' });
  const told = describeError(error);
  expect(told).toMatchObject({ name: 'TypeError', message: 'no [email]', code: '123' });
  expect('stack' in told && told.stack.length).toBeGreaterThan(0);
  expect(JSON.stringify(told)).not.toContain('a@b.test');
  expect(describeError('sara@example.test')).toEqual({ name: 'string' });
});

test('only the organization is taken from an address', () => {
  expect(organizationIn('/ar/o/green-tigris-a1b2c3/members?x=1')).toBe('green-tigris-a1b2c3');
  expect(organizationIn('/en/o/green-tigris-a1b2c3')).toBe('green-tigris-a1b2c3');
  expect(organizationIn('/ar/invite/abc')).toBeUndefined();
});

test('a request id must look like one', () => {
  expect(requestIdIn({ 'x-request-id': '3f2504e0-4f89-41d3-9a0c-0305e82c3301' })).toBeDefined();
  expect(requestIdIn({ 'x-request-id': 'anything else' })).toBeUndefined();
  expect(requestIdIn({})).toBeUndefined();
});
