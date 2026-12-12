import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuth, sameSiteOnly } from '../src/auth.js';

const basic = (pass) => `Basic ${Buffer.from(`admin:${pass}`).toString('base64')}`;

test('no password: everything is open', () => {
  assert.equal(createAuth('').check(undefined), 'ok');
});

test('a password is checked, and wrong ones pause sign-in', () => {
  const auth = createAuth('correct horse');
  assert.equal(auth.check(undefined), 'wrong');
  assert.equal(auth.check(basic('correct horse')), 'ok');
  assert.equal(auth.check(basic('a:b:c')), 'wrong');
  for (let i = 0; i < 9; i += 1) auth.check(basic('nope'));
  assert.equal(auth.check(basic('correct horse')), 'paused');
});

test('sameSiteOnly refuses cross-site POSTs', () => {
  const run = (method, origin) => {
    let status = 200;
    const res = { status(code) { status = code; return { json() {} }; } };
    sameSiteOnly({ method, headers: { origin, host: 'tower:4000' } }, res, () => {});
    return status;
  };
  assert.equal(run('POST', 'http://evil.example'), 403);
  assert.equal(run('POST', 'http://tower:4000'), 200);
  assert.equal(run('POST', undefined), 200); // scripts and curl
  assert.equal(run('GET', 'http://evil.example'), 200);
});
