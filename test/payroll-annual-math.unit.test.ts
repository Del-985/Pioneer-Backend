import test from 'node:test';
import assert from 'node:assert/strict';
import {annualFigures,type AnnualPayment} from '../src/modules/employees/payroll-annual-math.js';
import {filingFigures,quarterDates} from '../src/modules/employees/payroll-filing-math.js';
import {remittanceRole} from '../src/modules/employees/payroll-remittance.service.js';
const wage=(over:Partial<AnnualPayment>={}):AnnualPayment=>({id:'first',personKey:'employee',name:'Employee',payDate:'2026-10-02',gross:500000,federal:50000,ss:31000,medicare:7250,additional:0,ohio:10000,toledo:12500,school:5000,district:'4801',schoolBasis:'traditional',futa:3000,ohioUi:14250,employerSs:31000,employerMedicare:7250,overtime:10000,priorSs:0,priorMedicare:0,priorFuta:0,priorUi:0,...over});
test('annual W-2/W-3 combines the same person across payrolls and uses capped FUTA/UI wages',()=>{
 const result=annualFigures([wage(),wage({id:'second',payDate:'2026-11-06',priorSs:500000,priorMedicare:500000,priorFuta:500000,priorUi:500000,futa:1200,ohioUi:11400})],2026,{employee:5000});
 assert.equal(result.people.length,1);assert.equal(result.w3.box1,1000000);assert.equal(result.w3.box4,62000);
 assert.equal(result.futa.taxableWages,700000);assert.equal(result.futa.aboveWageBase,300000);assert.equal(result.futa.taxAtFullCreditCents,4200);assert.equal(result.quarters[3]?.ohioUiWages,900000);
 assert.equal(result.qualifiedOvertimeTotalCents,5000);assert.equal(result.people[0]?.districts['4801']?.tax,10000);assert.deepEqual(result.blockers,[]);
});
test('annual worksheet rejects missing or inflated overtime premium and omitted prior wages',()=>{
 const a=wage({priorMedicare:10});
 assert.equal(annualFigures([a],2026,{}).blockers.length,2);
 assert.match(annualFigures([wage()],2026,{employee:10001}).blockers[0]!,/exceeds/);
 assert.equal(annualFigures([],2027,{}).paymentCount,0);
});
test('quarterly 2027 worksheet has all four periods and new Social Security cap',()=>{
 assert.deepEqual(quarterDates(1,2027),{start:'2027-01-01',end:'2027-03-31'});
 assert.deepEqual(quarterDates(2,2027),{start:'2027-04-01',end:'2027-06-30'});
 assert.deepEqual(quarterDates(4,2027),{start:'2027-10-01',end:'2027-12-31'});
 const r=filingFigures([{id:'a',personKey:'e',payDate:'2027-02-01',periodStart:'2027-01-25',periodEnd:'2027-02-01',gross:100000,federal:0,ss:3100,medicare:1450,additional:0,employerSs:3100,employerMedicare:1450,ohio:0,toledo:2500,school:0,district:'none',priorSs:19180000,priorMedicare:19180000}],1,0,0,2027);
 assert.equal(r.lines.line5aWages,50000);assert.deepEqual(r.problems,[]);assert.equal(r.monthly.length,3);
});
test('IRS remittances are explicitly classified and never mix Form 940 with 941',()=>{
 assert.equal(remittanceRole('irs','Form 940 deposit'),'federalUnemployment');
 assert.equal(remittanceRole('irs','941 deposit'),'federalPayrollTax');
 assert.equal(remittanceRole('irs','FUTA'),null);assert.equal(remittanceRole('ssa','W-2'),null);
});
