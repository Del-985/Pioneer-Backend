import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allowedMobileOperation,hasMobileAdminAccess} from '../src/modules/admin-mobile/admin-mobile-policy.js';
const unit='/business-units/11111111-1111-4111-8111-111111111111';
test('only enumerated native operations are enabled',()=>{
 assert.ok(allowedMobileOperation('GET',unit+'/payroll/runs'));
 assert.ok(allowedMobileOperation('POST',unit+'/customers'));
 assert.ok(allowedMobileOperation('POST',unit+'/payroll/leave/requests/22222222-2222-4222-8222-222222222222/review'));
 assert.ok(allowedMobileOperation('PATCH','/legal-entities/22222222-2222-4222-8222-222222222222'));
 assert.ok(allowedMobileOperation('PATCH',unit+'/contacts/22222222-2222-4222-8222-222222222222/status'));
 for(const [method,path] of [['POST',unit+'/payroll/runs'],['POST',unit+'/scout/interactions/remove'],['GET','/bookkeeping'],['DELETE','/users'],['POST','/users'],['GET',unit+'/customers/../payroll/runs'],['GET',unit+'/files']] as const)assert.equal(allowedMobileOperation(method,path),false);
});
test('employee-only and empty assignments are denied',()=>{
 assert.equal(hasMobileAdminAccess([{role:{key:'employee'},permissions:['employees.read']}]),false);
 assert.equal(hasMobileAdminAccess([{role:{key:'admin'},permissions:[]}]),false);
 assert.ok(hasMobileAdminAccess([{role:{key:'admin'},permissions:['employees.read']}]));
});
