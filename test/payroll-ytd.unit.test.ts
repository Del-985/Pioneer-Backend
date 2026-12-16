import assert from 'node:assert/strict';
import test from 'node:test';
import {knownWageMinimum,belowKnownWages} from '../src/modules/employees/payroll-ytd.js';
test('known payments give independent capped minimum wage evidence, not external totals',()=>{
 const r=knownWageMinimum(19_000_000,'2026-12-15');
 assert.deepEqual(r,{priorSocialSecurityWagesCents:18_450_000,priorMedicareWagesCents:19_000_000,priorFutaWagesCents:700_000,priorOhioUiWagesCents:900_000});
 assert.equal(knownWageMinimum(19_000_000,'2027-01-15').priorSocialSecurityWagesCents,19_000_000);
 assert.deepEqual(belowKnownWages({...r,priorMedicareWagesCents:0},r),['priorMedicareWagesCents']);
 assert.deepEqual(belowKnownWages({...r,priorMedicareWagesCents:r.priorMedicareWagesCents+1},r),[]);
 assert.throws(()=>knownWageMinimum(-1,'2026-12-15'));
 assert.throws(()=>belowKnownWages({...r,priorSocialSecurityWagesCents:-1},r));
});
