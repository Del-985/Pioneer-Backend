import assert from 'node:assert/strict';
import {test} from 'node:test';
import {base32,totp,matchingStep} from '../src/modules/auth/mfa.service.js';
test('RFC 6238 SHA1, six-digit truncation and Base32',()=>{
 const secret=Buffer.from('12345678901234567890');
 assert.equal(base32(secret),'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
 for(const [time,expected] of [[59,'287082'],[1111111109,'081804'],[1111111111,'050471'],[1234567890,'005924'],[2000000000,'279037'],[20000000000,'353130']] as const)assert.equal(totp(secret,Math.floor(time/30)),expected);
 assert.equal(matchingStep(secret,'287082',59000),1);
 assert.equal(matchingStep(secret,'287082',90000),null);
 assert.equal(matchingStep(secret,'not otp',59000),null);
});
