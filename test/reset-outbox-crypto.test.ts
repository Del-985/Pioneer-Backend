import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { sealResetToken, openResetToken } from '../src/modules/auth/reset-outbox-crypto.js';
test('queued password reset credentials are encrypted, authenticated, recipient-bound and expire', () => {
  const token = randomBytes(32).toString('base64url');
  const expiry = new Date(Date.now()+60000).toISOString();
  const email = 'test@example.test';
  const sealed = sealResetToken(token,email,expiry,'admin');
  assert.ok(!sealed.includes(token));
  assert.notEqual(sealed,sealResetToken(token,email,expiry,'admin'));
  assert.equal(openResetToken(sealed,email,expiry,'admin'),token);
  assert.throws(()=>openResetToken(sealed,'other@example.test',expiry,'admin'));
  assert.throws(()=>openResetToken(sealed,email,expiry,'employee'));
  assert.throws(()=>openResetToken(sealed,email,new Date(0).toISOString(),'admin'));
  const parts=sealed.split('.');
  parts[1]=(parts[1]![0]==='A'?'B':'A')+parts[1]!.slice(1);
  assert.throws(()=>openResetToken(parts.join('.'),email,expiry,'admin'));
});
