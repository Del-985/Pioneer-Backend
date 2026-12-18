import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument,PDFTextField,PDFCheckBox} from 'pdf-lib';
import {official940,officialW2,officialW3,officialToledoW3} from '../src/modules/employees/payroll-annual-form-pdf.js';
import {annualFigures} from '../src/modules/employees/payroll-annual-math.js';
import {officialAnnualFormSchema,type OfficialAnnualForm} from '../src/modules/employees/payroll-annual-form-input.js';
import {form940Figures,toledoFormFigures,w3FormFigures,w2LocalRows} from '../src/modules/employees/payroll-annual-form-math.js';
const employer={ein:'12-3456789',street:'123 Sample Avenue',city:'Toledo',state:'OH',zip:'43604',ohioAccount:'98765432',signerName:'Sample Manager',signerTitle:'Owner',phone:'419-555-0100'};
const personKey='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const get=<K extends OfficialAnnualForm['kind']>(kind:K,other:Record<string,unknown>)=>officialAnnualFormSchema.parse({kind,employer,ordinaryOriginalReturn:true,verifiedIdentityAndAmounts:true,...other}) as Extract<OfficialAnnualForm,{kind:K}>;
const employee={personKey,ssn:'234-56-7890',firstName:'Example M',lastName:'Employee',suffix:'',street:'456 Example Avenue',city:'Toledo',state:'OH',zip:'43604'};
function packet(year:number){
 const figures=annualFigures([{id:'test',personKey,name:'Example Employee',payDate:year+'-10-09',gross:100000,federal:5000,ss:6200,medicare:1450,additional:0,ohio:1500,toledo:2500,school:1000,district:'4801',schoolBasis:'traditional',futa:600,ohioUi:2850,employerSs:6200,employerMedicare:1450,overtime:10000,priorSs:0,priorMedicare:0,priorFuta:0,priorUi:0}],year,{[personKey]:3333});
 assert.equal(figures.blockers.length,0);
 return{year,figures,employerName:'Sample Test Employer LLC',externalRecords:[]};
}
const getValues=(doc:PDFDocument,short:string)=>doc.getForm().getFields().filter(f=>f instanceof PDFTextField&&(f.getName()===short||f.getName().endsWith('.'+short))).map(f=>(f as PDFTextField).getText()).filter(Boolean);
for(const year of [2026,2027])test('Official W-2 and W-3 '+year+' preserve tax-year copy and box mapping',async()=>{
 const p=packet(year),shift=year===2027?1:0;
 for(const copy of ['employee','employer_local']){
  const pdf=await PDFDocument.load(await officialW2(p,get('form-w2',{copy,employee,allBoxTreatmentVerified:true})));
  const count=copy==='employee'?3:2;
  assert.equal(pdf.getPageCount(),copy==='employee'?6:2);
  assert.equal(pdf.getForm().getFields().some(f=>f.getName().includes('.CopyA[')),false);
  assert.deepEqual(getValues(pdf,'f2_01[0]'),Array(count).fill('234-56-7890'));
  assert.deepEqual(getValues(pdf,'f2_09[0]'),Array(count).fill('1000.00'));
  assert.deepEqual(getValues(pdf,'f2_20[0]'),Array(count).fill('TT'));
  assert.deepEqual(getValues(pdf,'f2_21[0]'),Array(count).fill('33.33'));
  assert.deepEqual(getValues(pdf,'f2_'+(44+shift)+'[0]'),Array(count).fill('SD 4801'));
 }
 const pdf=await PDFDocument.load(await officialW3(p,get('form-w3',{payerKind:'941',contactName:'Sample Manager',contactEmail:'sample@example.test',allBoxTreatmentVerified:true,informationalCopyAcknowledged:true})));
 assert.equal(pdf.getPageCount(),2);
 assert.match(pdf.getTitle()!,/informational/);
 assert.deepEqual(getValues(pdf,'f1_27[0]'),['2000.00']);
 assert.deepEqual(getValues(pdf,'f1_28[0]'),['35.00']);
 assert.equal(w3FormFigures(p.figures).localTax,3500);
 assert.ok(pdf.getForm().getFields().filter(f=>f instanceof PDFCheckBox).some(f=>f.getName().includes('.b941[')&&(f as PDFCheckBox).isChecked()));
});
test('Official 940 and Toledo W-3 use actual remittances, not accrued liabilities',async()=>{
 const p=packet(2026);
 const remit=(authority:string,form_name:string,amount_cents:string)=>({id:authority,kind:'remittance',authority,form_name,amount_cents,period_start:'2026-10-01',period_end:'2026-10-31',completed_on:'2026-11-01'});
 const externalRecords=[remit('irs','Form 941','10000'),remit('irs','Form 940','300'),remit('toledo','Monthly Withholding','2000')];
 const l=form940Figures(p.figures,externalRecords,2026,0);
 assert.equal(l.line13,300);assert.equal(l.line14,300);
 assert.deepEqual(l.quarters,[0,0,0,600]);
 const doc=await PDFDocument.load(await official940({...p,externalRecords},get('form-940',{form940Required:true,fullCreditAndDepositsVerified:true,priorCreditCents:0,overpaymentChoice:'carry_forward',noExemptPaymentsOrAdjustments:true})));
 assert.equal(doc.getPageCount(),2);assert.deepEqual(getValues(doc,'f1_34[0]'),['3']);assert.deepEqual(getValues(doc,'f1_36[0]'),['3']);
 const t=toledoFormFigures(p.figures,externalRecords,2026);assert.equal(t.monthly[9],2000);assert.equal(t.balance,500);
 const city=await PDFDocument.load(await officialToledoW3({...p,externalRecords},get('toledo-w3',{toledoAccount:'123456',monthlyRemittancesVerified:true,ordinaryToledoWorkplaceNoRemoteOrExtraResidentTax:true,accountRemainsActive:true})));
 assert.equal(city.getPageCount(),1);assert.deepEqual(getValues(city,'10'),['20.00']);assert.deepEqual(getValues(city,'7  BALANCE OF TAX LINE 5  LINE 6'),['5.00']);
 assert.throws(()=>toledoFormFigures(p.figures,[{...externalRecords[2]!,period_end:'2026-12-31'}],2026),/months/);
});
test('Additional localities and invalid SSNs are blocked',()=>{
 const p=packet(2026);p.figures.people[0]!.districts['9999']={wages:100,tax:1};
 assert.throws(()=>w2LocalRows(p.figures.people[0]!),/More than two/);
 assert.throws(()=>get('form-w2',{copy:'employee',employee:{...employee,ssn:'000-00-0000'},allBoxTreatmentVerified:true}));
});
