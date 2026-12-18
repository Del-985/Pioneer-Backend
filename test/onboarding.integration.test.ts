import {onboarding,w2Identity} from '../src/modules/employees/personnel.service.js';
import {decryptRow,sha256} from '../src/modules/employees/personnel-vault.js';
import {hashPassword} from '../src/modules/auth/password.js';
import {totp} from '../src/modules/auth/mfa.service.js';
import {inviteEmployeeAccount} from '../src/modules/employees/admin-employee-account.service.js';
import {randomBytes,createCipheriv} from 'node:crypto';
import {createEmployeeSchema,updateEmployeeSchema} from '../src/modules/employees/admin-employee.schemas.js';
import {annualContext,prepareAnnual,reviewAnnual,annualDetail,downloadOfficialAnnual} from '../src/modules/employees/payroll-annual.service.js';
import {remittancePreview,postRemittance} from '../src/modules/employees/payroll-remittance.service.js';
import {settlementPreview,postSettlement} from '../src/modules/employees/payroll-settlement.service.js';
import {filingContext,prepareFiling,reviewFiling,filingDetail,download941} from '../src/modules/employees/payroll-filing.service.js';
import {PDFDocument} from 'pdf-lib';
import {employeePaymentStatement,recordExternalTax,listExternalTax,recordPayment,reversePayment,listPayments,paidReport,employeePayments,paymentStatement} from '../src/modules/employees/payroll-payments.service.js';
import {prepareProvider} from '../src/modules/employees/payroll-provider.service.js';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test,{after} from 'node:test';
import {pool} from '../src/db/pool.js';
import {env} from '../src/config/env.js';
import {setPayrollRate,preparePayroll,approvePayroll,postPayroll} from
 '../src/modules/employees/payroll.service.js';
import {prepareNativeCalculation,approveNativeCalculation} from
 '../src/modules/employees/payroll-native.service.js';
import {
 electionSchema,addElection,listElections,addOpening,listOpenings,
 taxPrepareSchema,prepareTax,approveTax,voidTax,listTax,taxDetail,employeeTaxPreview,knownWages,
} from '../src/modules/employees/payroll-tax.service.js';

const id=()=>randomUUID();const x={entity:id(),unit:id(),otherUnit:id(),
 manager:id(),worker:id(),other:id(),employee:id(),otherEmployee:id(),
 expense:id(),payable:id()};
const bad=(status:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&
 'statusCode' in e&&e.statusCode===status;
const prepare={payDate:'2026-10-09',regularPayrollVerified:true as const,
 employerTaxes:{ohioUiRateBps:285,futaEffectiveRateBps:60,verified:true as const,
 recordReference:'Verified assigned total Ohio rate and full FUTA credit eligibility'}};
const openingExtra={payDate:prepare.payDate,legalEmployerOnly:true as const,
 priorFutaWagesCents:0,priorOhioUiWagesCents:0};
const rules={employeeId:x.employee,effectiveOn:'2026-09-01',w4FormYear:2026,
 federalStatus:'single' as const,federalTwoJobs:false,
 federalStep3CreditsCents:0,federalStep4aIncomeCents:0,
 federalStep4bDeductionsCents:0,federalStep4cExtraCents:0,
 ohioIt4Exemptions:1,schoolDistrictCode:'none' as const,
 schoolDistrictBasis:'none' as const,schoolDistrictRateBps:0,
 toledoWorkplaceConfirmed:true,signedFederalW4OnFile:true as const,
 signedOhioIt4OnFile:true as const,verifiedSchoolDistrict:true as const,
 recordReference:'Signed W-4 and Ohio IT-4 stored in personnel files',
};
after(async()=>{await pool.end();});
test('late invitation retains wages, protected forms bind to the hire and a rehire resets review',async(t)=>{
 const slug='onboard-'+x.entity.slice(0,8);
 await pool.query(`INSERT INTO legal_entities(id,legal_name,display_name,slug)
 VALUES($1,'Native Tax Test','Native Tax Test',$2)`,[x.entity,slug]);
 await pool.query(`INSERT INTO business_units(id,legal_entity_id,name,slug)
 VALUES($1,$3,'Tax Unit',$4),($2,$3,'Other Tax Unit',$5)`,
 [x.unit,x.otherUnit,x.entity,slug+'-u',slug+'-other']);
 await pool.query(`INSERT INTO users(id,email,display_name) VALUES
 ($1,$4,'Tax Manager'),($2,$5,'Tax Worker'),($3,$6,'Outside Worker')`,
 [x.manager,x.worker,x.other,slug+'-mgr@test.invalid',
 slug+'-worker@test.invalid',slug+'-other@test.invalid']);
 await pool.query(`INSERT INTO user_role_assignments(user_id,role_id)
 SELECT $1,id FROM roles WHERE key='platform_admin'`,[x.manager]);
 await pool.query(`INSERT INTO employees(id,business_unit_id,user_id,display_name,employee_number)
 VALUES($1,$3,NULLIF($5::uuid,$5::uuid),'Tax Worker','TAX-001'),
  ($2,$4,$6,'Outside Worker','TAX-002')`,
 [x.employee,x.otherEmployee,x.unit,x.otherUnit,x.worker,x.other]);
 await pool.query(`INSERT INTO ledger_accounts(id,legal_entity_id,code,name,account_type)
 VALUES($1,$3,'6200','Wage Expense','expense'),
 ($2,$3,'2150','Wages Payable','liability')`,
 [x.expense,x.payable,x.entity]);
 for(const day of ['2026-09-28','2026-09-29','2026-09-30','2026-10-01','2026-10-02']){
  await pool.query(`INSERT INTO employee_time_entries(
    business_unit_id,employee_id,clock_in_at,clock_out_at,review_status)
    VALUES($1,$2,$3::timestamptz,$3::timestamptz+interval '9 hours','approved')`,
   [x.unit,x.employee,day+'T14:00:00Z']);
 }
 await setPayrollRate(x.manager,x.unit,{employeeId:x.employee,
  effectiveOn:'2026-09-01',hourlyCents:2000,overtimeMultiplierBps:15000});
 await pool.query("UPDATE employees SET user_id=NULL,hire_date='2026-09-01',email=$2 WHERE id=$1",[x.employee,slug+'-new@test.invalid']);
 const run=(await preparePayroll(x.manager,x.unit,{
  periodStart:'2026-09-28',periodEnd:'2026-10-05'})).data;
 await approvePayroll(x.manager,x.unit,run.id);
 await postPayroll(x.manager,x.unit,run.id);
 await prepareNativeCalculation(x.manager,x.unit,run.id);
 await approveNativeCalculation(x.manager,x.unit,run.id);
 await assert.rejects(prepareTax(x.manager,x.unit,run.id,prepare),bad(409));
 assert.equal(createEmployeeSchema.safeParse({displayName:'Test'}).success,false);
 assert.equal(updateEmployeeSchema.safeParse({notes:'SSN 000-11-2222'}).success,false);
 const key=randomBytes(32);process.env.PIONEER_PERSONNEL_KEY=key.toString('hex');
 const mkey=randomBytes(32),secret=randomBytes(20),iv=randomBytes(12);
 process.env.PIONEER_MFA_KEY=mkey.toString('hex');
 const password=randomUUID(),cipher=createCipheriv('aes-256-gcm',mkey,iv);
 cipher.setAAD(Buffer.from('mfa:'+x.manager));
 const enc=Buffer.concat([cipher.update(secret),cipher.final()]);
 await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2',[await hashPassword(password),x.manager]);
 const status=async()=>(await onboarding(x.manager,x.unit,x.employee)).data;
 const {cycle}=await status();
 const owner=async(action:string,payload?:unknown,etc={})=>{
  await pool.query('UPDATE user_mfa SET last_step=0 WHERE user_id=$1',[x.manager]);
  return (await onboarding(x.manager,x.unit,x.employee,{cycle,action,payload,password,otp:totp(secret,Math.floor(Date.now()/30000)),...etc})).data;
 };
 await assert.rejects(owner('setup',{}),bad(403));
 await pool.query('INSERT INTO user_mfa(user_id,secret_ciphertext,last_step) VALUES($1,$2,0)',[x.manager,Buffer.concat([iv,cipher.getAuthTag(),enc]).toString('base64url')]);
 const missing={federal:'missing',ohio:'missing',w4Id:null,it4Id:null,code:'4807',basis:'none',rate:0,verifiedSchoolDistrict:true,toledoWorkplaceConfirmed:true,reviewed:true,effectiveOn:'2026-09-01'};
 await owner('tax',missing);
 const fallback=(await listElections(x.manager,x.unit)).data[0];
 assert.ok(fallback.federalDefault&&fallback.ohioDefault&&!fallback.signedFederalW4OnFile&&!fallback.signedOhioIt4OnFile);
 const pay=async(runId:string,prior:number,payDate:string,gross:number)=>{
  await addOpening(x.manager,x.unit,runId,{...openingExtra,payDate,employeeId:x.employee,priorFutaWagesCents:prior,priorOhioUiWagesCents:prior,
   priorSocialSecurityWagesCents:prior,priorMedicareWagesCents:prior,verifiedFromPayrollRecords:true,recordReference:'Verified synthetic payroll history'});
  await prepareTax(x.manager,x.unit,runId,{...prepare,payDate});await approveTax(x.manager,x.unit,runId);
  const approved=(await taxDetail(x.manager,x.unit,runId)).data;
  return (await recordPayment(x.manager,x.unit,runId,{requestKey:id(),employeeId:x.employee,payDate,method:'check',
   reference:'CHK-'+x.entity.slice(0,8)+payDate.slice(-2),evidenceReference:'Synthetic record for payroll test',
   grossReviewReference:'Synthetic independent weekly reconciliation',independentlyVerifiedGrossCents:gross,netPaidCents:approved.lines[0].projectedNetCents,
   employeeAddress:'Sample Street, Toledo OH',paymentCompleted:true,statementDelivery:'print_and_deliver'})).data;
 };
 const first=await pay(run.id,0,prepare.payDate,95000);
 assert.equal(first.statement.recordedYtd.grossCents,95000);
 const {userId}=await inviteEmployeeAccount(x.manager,x.unit,x.employee,{ipAddress:null,userAgent:null});
 await pool.query("INSERT INTO employee_time_entries(business_unit_id,employee_id,clock_in_at,clock_out_at,review_status) VALUES($1,$2,'2026-10-05T14:00:00Z','2026-10-05T18:00:00Z','approved')",[x.unit,x.employee]);
 const r=(await preparePayroll(x.manager,x.unit,{periodStart:'2026-10-05',periodEnd:'2026-10-12'})).data;
 await approvePayroll(x.manager,x.unit,r.id);await postPayroll(x.manager,x.unit,r.id);
 await prepareNativeCalculation(x.manager,x.unit,r.id);await approveNativeCalculation(x.manager,x.unit,r.id);
 const known=await knownWages(x.manager,x.unit,r.id,{payDate:'2026-10-16'});
 assert.equal(known.data[0].knownRecordedGrossCents,95000);
 const second=await pay(r.id,95000,'2026-10-16',8000);
 assert.equal(second.statement.recordedYtd.grossCents,103000);
 const ac=(await annualContext(x.manager,x.unit,2026)).data;
 assert.equal(ac.persons.length,1);assert.equal(ac.paymentCount,2);
 const year=(await prepareAnnual(x.manager,x.unit,{year:2026,allWagesIncluded:true,ordinaryOhioToledoPayroll:true,identityAndWageClassificationVerified:true,futaFullCreditVerified:true,qualifiedOvertime:[{personKey:ac.persons[0].personKey,premiumCents:5000,evidence:'Synthetic overtime calculation'}],reviewReference:'Synthetic annual review evidence'})).data;
 assert.equal(year.figures.people.length,1);assert.equal(year.figures.w3.box1,103000);
 await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2',[await hashPassword(password),userId]);
 const self=async(action:string,payload?:unknown,etc={})=>(await onboarding(userId,x.unit,null,{cycle,password,action,payload,...etc})).data;
 await assert.rejects(onboarding(x.other,x.unit,null),bad(403));
 await assert.rejects(self('verify'),bad(403));
 await owner('setup',{classification:'seasonal',hourlyNonexempt:true,shortHire:false,everify:false,offerAccepted:true,handbook:'2026',leave:'Leave policy',safety:'Safety guide',equipment:'None',bwc:'Test'});
 const number=['123','45','6789'].join('');
 const identity={firstName:'Example',lastName:'Test',birth:'1990-01-01',street:'11 Sample Way',city:'Toledo',state:'OH',zip:'43601',ssn:number,confirm:number,confirmed:true,pending:false};
 await assert.rejects(self('identity',{...identity,confirm:'000000000'}),bad(409));
 const profile=await self('identity',identity);
 const masked=await status();
 assert.ok(!JSON.stringify(masked).includes(number));assert.equal(masked.last4,number.slice(-4));
 await owner('verify',null,{id:profile.id,accepted:true});
 const taxForms:any={it4:{district:'Toledo City',code:'4807',self:1,spouse:0,dependents:0,extra:0},i9:{offerAccepted:true,unassisted:true,otherNames:'',includeSSN:false,status:'citizen',idType:'',number:'',country:'',until:''}};
 if(masked.day.startsWith('2026'))taxForms.w4={status:'single',twoJobs:false,child:0,other:0,credits:0,income:0,deductions:0,extra:500,exempt:false};
 const docs:any={};
 for(const [kind,input] of Object.entries(taxForms)){
  const preview=await self('preview',input,{kind});
  const approval={kind,signature:'Example Test',accepted:true,token:preview.token};
  if(kind==='it4')await assert.rejects(self('sign',{...input as any,extra:200},approval),bad(409));
  docs[kind]=await self('sign',input,approval);
  await assert.rejects(self('sign',input,approval),bad(409));
  assert.equal(docs[kind].digest,sha256(Buffer.from(docs[kind].pdf,'base64')));
 }
 const review={sectionId:docs.i9.id,listA:[{title:'Sample',issuer:'Example',number:'Test',expires:'2030-01-01'}],examiner:'Test, Person',title:'Owner',address:'14 Sample Street Toledo OH 43605',examined:true,notes:'',reverify:''};
 const preview=await owner('preview',review,{kind:'review'});
 await owner('sign',review,{kind:'review',token:preview.token,signature:review.examiner,accepted:true});
 assert.equal((await status()).eligible,true);
 await assert.rejects(owner('tax',{...missing,it4Id:docs.it4.id,w4Id:docs.w4?.id??null}),bad(409));
 await owner('tax',{...missing,ohio:'signed',federal:docs.w4?'signed':'missing',it4Id:docs.it4.id,w4Id:docs.w4?.id??null,effectiveOn:'2026-12-18'});
 const report=await owner('report',{ein:'123456789',address:'1 Sample St',city:'Toledo',state:'OH',zip:'43604',email:'',confirmed:true});
 assert.ok(report.pdf);assert.equal((await status()).completed,false);
 await assert.rejects(self('reveal',null,{id:report.id}),bad(403));
 await owner('filed',{date:'2026-09-01',receipt:'Synthetic',submitted:true});
 assert.equal((await status()).completed,true);
 const c=await pool.connect();
 try{
  await c.query('UPDATE user_mfa SET last_step=0 WHERE user_id=$1',[x.manager]);
  const data=await w2Identity(c,x.manager,x.entity,ac.persons[0].personKey,password,totp(secret,Math.floor(Date.now()/30000)));
  assert.equal(data.ssn,number);
  await c.query("CREATE TEMP TABLE personnel_restore AS SELECT * FROM personnel_records WHERE id=$1",[profile.id]);
  const saved=(await c.query('SELECT * FROM personnel_restore')).rows[0];
  assert.ok(!saved.sealed.includes(number));
  assert.equal(decryptRow(saved).ssn,number);assert.throws(()=>decryptRow({...saved,employee_id:id()}));
  delete process.env.PIONEER_PERSONNEL_KEY;assert.throws(()=>decryptRow(saved));process.env.PIONEER_PERSONNEL_KEY=key.toString('hex');
  await assert.rejects(c.query('DELETE FROM personnel_records WHERE id=$1',[profile.id]));
 }finally{c.release();}
 await pool.query("UPDATE employees SET status='terminated',termination_date='2026-10-20' WHERE id=$1",[x.employee]);
 await assert.rejects(onboarding(userId,x.unit,null),bad(403));
 await pool.query("UPDATE employees SET status='active',hire_date='2026-12-19' WHERE id=$1",[x.employee]);
 const rehire=await status();assert.notEqual(rehire.cycle,cycle);assert.equal(rehire.reportDue,'2027-01-08');assert.ok(!rehire.last4&&!rehire.tax);
 await assert.rejects(self('reveal',null,{id:profile.id}),bad(409));
});
