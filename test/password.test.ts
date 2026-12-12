import assert from 'node:assert/strict';
import test from 'node:test';
import { hashPassword, verifyPassword } from '../src/modules/auth/password.js';

test('password hashes verify only the original password', async () => {
  const hash = await hashPassword('correct-horse-battery-staple');
  assert.equal(await verifyPassword('correct-horse-battery-staple', hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);
  assert.match(hash, /^scrypt\$/);
});

import {scryptSync} from 'node:crypto';
import {passwordNeedsRehash} from '../src/modules/auth/password.js';
test('legacy password hash verifies and requires upgrade',async()=>{const salt=Buffer.alloc(16,7);const key=scryptSync('legacy-password',salt,64,{N:16384,r:8,p:1});const hash=['scrypt',16384,8,1,salt.toString('base64url'),key.toString('base64url')].join('$');assert.equal(await verifyPassword('legacy-password',hash),true);assert.equal(passwordNeedsRehash(hash),true);assert.equal(passwordNeedsRehash(await hashPassword('new-password')),false);assert.equal(await verifyPassword('legacy-password',hash.replace('16384','99999999')),false);});
