import test from 'node:test';
import assert from 'node:assert/strict';
import {ordinarySettlementLines} from '../src/modules/employees/payroll-settlement.service.js';
const amounts={gross_cents:100000,projected_net_cents:79750,federal_income_cents:10000,
 social_security_cents:6200,medicare_cents:1450,additional_medicare_cents:0,
 ohio_income_cents:1000,toledo_income_cents:1600,school_income_cents:0,total_withholding_cents:20250,
 reimbursement_cents:0,voluntary_deductions_cents:0,employer_social_security_cents:6200,
 employer_medicare_cents:1450,employer_futa_cents:600,employer_ohio_ui_cents:1000};
test('settlement releases gross wages, credits net cash and accrues employer and employee tax without duplicating wages',()=>{
 const lines=ordinarySettlementLines(amounts);
 assert.equal(lines.find(l=>l.role==='grossWagesPayable')?.debitCents,100000);
 assert.equal(lines.find(l=>l.role==='cash')?.creditCents,79750);
 assert.equal(lines.find(l=>l.role==='federalPayrollTax')?.creditCents,25300);
 assert.equal(lines.find(l=>l.role==='employerTaxExpense')?.debitCents,9250);
 assert.equal(lines.reduce((s,l)=>s+l.debitCents,0),lines.reduce((s,l)=>s+l.creditCents,0));
 assert.ok(!lines.some(l=>l.role==='schoolDistrictTax'));
});
test('nonordinary and malformed frozen amounts fail closed',()=>{
 for(const x of [{reimbursement_cents:100},{voluntary_deductions_cents:100},{gross_cents:99999},{projected_net_cents:1},{employer_futa_cents:-1},{social_security_cents:'6200'}])
  assert.throws(()=>ordinarySettlementLines({...amounts,...x}));
});
