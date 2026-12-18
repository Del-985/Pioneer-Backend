import {noSsn,ssnNotice} from './personnel-safety.js';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {pool} from '../../db/pool.js';
import {HttpError} from '../../lib/http-error.js';
import {assertBusinessUnitPermission} from '../access/authorization.service.js';

const roles={
 cash:'asset',employerTaxExpense:'expense',federalPayrollTax:'liability',
 ohioIncomeTax:'liability',toledoIncomeTax:'liability',schoolDistrictTax:'liability',
 federalUnemployment:'liability',ohioUnemployment:'liability',
} as const;
type Role=keyof typeof roles;
type LineRole=Role|'grossWagesPayable';
type Line={role:LineRole;label:string;debitCents:number;creditCents:number};
const uuid=z.string().uuid();
export const settlementSchema=z.object({
 accounts:z.object({
  cash:uuid.optional(),employerTaxExpense:uuid.optional(),federalPayrollTax:uuid.optional(),
  ohioIncomeTax:uuid.optional(),toledoIncomeTax:uuid.optional(),schoolDistrictTax:uuid.optional(),
  federalUnemployment:uuid.optional(),ohioUnemployment:uuid.optional(),
 }).strict(),
 verifiedAccounts:z.literal(true),verifiedNotAlreadyPosted:z.literal(true),
 evidenceReference:z.string().trim().min(12).max(500).refine(noSsn,ssnNotice),
}).strict();
const conflict=(message:string)=>new HttpError(409,'PAYROLL_SETTLEMENT_REVIEW',message);
function cents(value:unknown){if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw conflict('Invalid frozen payroll amount. Reconcile the payment before posting.');return value;}
export function ordinarySettlementLines(amounts:Record<string,unknown>):Line[]{
 const n=(k:string)=>cents(amounts[k]);
 if(n('reimbursement_cents')||n('voluntary_deductions_cents'))throw conflict('Reimbursements and voluntary deductions need separately mapped and reviewed settlement accounts.');
 const withheld=n('federal_income_cents')+n('social_security_cents')+n('medicare_cents')+n('additional_medicare_cents')+n('ohio_income_cents')+n('toledo_income_cents')+n('school_income_cents');
 if(withheld!==n('total_withholding_cents')||n('gross_cents')!==n('projected_net_cents')+withheld)throw conflict('The frozen gross, net and employee withholding do not reconcile.');
 const employer=n('employer_social_security_cents')+n('employer_medicare_cents')+n('employer_futa_cents')+n('employer_ohio_ui_cents');
 const lines:Line[]=[
  {role:'grossWagesPayable',label:'Release accrued gross wages',debitCents:n('gross_cents'),creditCents:0},
  {role:'employerTaxExpense',label:'Employer payroll tax expense',debitCents:employer,creditCents:0},
  {role:'cash',label:'Actual net wages paid',debitCents:0,creditCents:n('projected_net_cents')},
  {role:'federalPayrollTax',label:'Federal income, Social Security and Medicare payable',debitCents:0,creditCents:n('federal_income_cents')+n('social_security_cents')+n('medicare_cents')+n('additional_medicare_cents')+n('employer_social_security_cents')+n('employer_medicare_cents')},
  {role:'ohioIncomeTax',label:'Ohio income tax payable',debitCents:0,creditCents:n('ohio_income_cents')},
  {role:'toledoIncomeTax',label:'Toledo income tax payable',debitCents:0,creditCents:n('toledo_income_cents')},
  {role:'schoolDistrictTax',label:'School district income tax payable',debitCents:0,creditCents:n('school_income_cents')},
  {role:'federalUnemployment',label:'FUTA payable',debitCents:0,creditCents:n('employer_futa_cents')},
  {role:'ohioUnemployment',label:'Ohio unemployment payable',debitCents:0,creditCents:n('employer_ohio_ui_cents')},
 ].filter(l=>l.debitCents||l.creditCents) as Line[];
 const debit=lines.reduce((s,l)=>s+l.debitCents,0),credit=lines.reduce((s,l)=>s+l.creditCents,0);
 if(!Number.isSafeInteger(debit)||debit<=0||debit!==credit)throw conflict('Payroll settlement does not balance.');
 return lines;
}
async function transaction<T>(fn:(c:PoolClient)=>Promise<T>){
 const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c);await c.query('COMMIT');return value;}catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
}
async function load(c:PoolClient,unit:string,paymentId:string){
 const scope=await c.query<{legal_entity_id:string}>(`SELECT u.legal_entity_id FROM business_units u
 JOIN legal_entities e ON e.id=u.legal_entity_id WHERE u.id=$1 AND u.status='active' FOR UPDATE OF e,u`,[unit]);
 if(!scope.rows[0])throw new HttpError(404,'BUSINESS_NOT_FOUND','Active business not found.');
 const entity=scope.rows[0].legal_entity_id;
 const q=await c.query(`SELECT p.id,p.pay_date::text,p.net_cents::text,p.statement,
 r.id AS run_id,r.status AS run_status,r.gross_cents::text AS run_gross,r.wages_payable_account_id,
 r.journal_entry_id AS accrual_id,v.id AS reversal_id
 FROM payroll_payments p JOIN payroll_runs r ON r.id=p.payroll_run_id
 LEFT JOIN payroll_payment_reversals v ON v.payment_id=p.id
 WHERE p.id=$1 AND p.business_unit_id=$2 AND p.legal_entity_id=$3 FOR UPDATE OF p,r`,[paymentId,unit,entity]);
 const p=q.rows[0];if(!p)throw new HttpError(404,'PAYMENT_NOT_FOUND','Payment not found.');
 const existing=(await c.query(`SELECT id,status,entry_date::text FROM journal_entries
 WHERE legal_entity_id=$1 AND business_unit_id=$2 AND source_type='payroll_payment_settlement' AND source_id=$3`,[entity,unit,paymentId])).rows[0];
 const blockers:string[]=[];
 if(p.reversal_id)blockers.push('Payment is reversed; reconcile any existing settlement in Books separately.');
 if(existing)blockers.push('A settlement journal already exists for this payment; review it in Books instead of posting again.');
 if(p.run_status!=='posted'||!p.accrual_id||!p.wages_payable_account_id)blockers.push('Post the approved gross wages accrual into Books first.');
 if(!Array.isArray(p.statement?.additions)||p.statement.additions.length)blockers.push('Separate wage adjustments require reviewed manual settlement of their own accruals.');
 if(p.accrual_id){
  const accrual=(await c.query(`SELECT j.status,j.source_type,j.source_id,j.entry_date::text,
   coalesce(sum(l.credit_cents-l.debit_cents) FILTER (WHERE l.account_id=$3),0)::text AS payable
   FROM journal_entries j JOIN journal_lines l ON l.journal_entry_id=j.id
   WHERE j.id=$1 AND j.business_unit_id=$2 AND j.legal_entity_id=$4 GROUP BY j.id`,[p.accrual_id,unit,p.wages_payable_account_id,entity])).rows[0];
  if(!accrual||accrual.status!=='posted'||accrual.source_type!=='payroll_run'||accrual.source_id!==p.run_id||Number(accrual.payable)!==Number(p.run_gross)||accrual.entry_date>p.pay_date)
   blockers.push('The original posted gross accrual does not match this payroll or payday.');
  const aggregate=(await c.query(`SELECT coalesce(sum((p.statement->'amounts'->>'gross_cents')::bigint),0)::text AS gross
   FROM payroll_payments p JOIN journal_entries j ON j.source_id=p.id AND j.source_type='payroll_payment_settlement' AND j.status='posted'
   WHERE p.payroll_run_id=$1 AND p.business_unit_id=$2 AND p.id<>$3`,[p.run_id,unit,paymentId])).rows[0];
  if(Number(aggregate.gross)+Number(p.statement?.amounts?.gross_cents)>Number(p.run_gross))
   blockers.push('Settlement would exceed the run’s accrued gross wages.');
 }
 let lines:Line[]=[];
 try{lines=ordinarySettlementLines(p.statement.amounts);
  if(Number(p.net_cents)!==p.statement.amounts.projected_net_cents)throw conflict('Recorded cash payment and frozen net wages do not match.');
 }catch(error){blockers.push(error instanceof Error?error.message:'Frozen payroll amounts could not be reconciled.');}
 const accounts=(await c.query(`SELECT id,code,name,account_type AS "accountType" FROM ledger_accounts
 WHERE legal_entity_id=$1 AND status='active' AND account_type IN ('asset','expense','liability') ORDER BY code`,[entity])).rows;
 const payable=accounts.find(a=>a.id===p.wages_payable_account_id&&a.accountType==='liability');
 if(!payable)blockers.push('The original wages payable account must be an active liability.');
 return{entity,p,existing,blockers,lines,accounts,payable};
}
export async function settlementPreview(user:string,unit:string,paymentId:string){
 await assertBusinessUnitPermission(user,unit,'payroll.payments.read');
 await assertBusinessUnitPermission(user,unit,'bookkeeping.read');
 return transaction(async c=>{
  const x=await load(c,unit,paymentId);
  return{data:{paymentId,payDate:x.p.pay_date,employeeName:x.p.statement.employeeName,
    journal:x.existing??null,blockers:x.blockers,canPost:x.blockers.length===0,
    lines:x.lines.map(line=>({...line,accountType:line.role==='grossWagesPayable'?'liability':roles[line.role],
      fixedAccountId:line.role==='grossWagesPayable'?x.payable?.id:null})),
    accounts:x.accounts,bankTransferInitiated:false,taxRemittanceInitiated:false}};
 });
}
export async function postSettlement(user:string,unit:string,paymentId:string,raw:z.input<typeof settlementSchema>){
 const input=settlementSchema.parse(raw);
 await assertBusinessUnitPermission(user,unit,'payroll.payments.record');
 await assertBusinessUnitPermission(user,unit,'bookkeeping.post');
 return transaction(async c=>{
  const x=await load(c,unit,paymentId);
  if(x.existing)throw conflict('A settlement journal already exists. Refresh the payment to review it.');
  if(x.blockers.length)throw conflict(x.blockers.join(' '));
  const selected=x.lines.map(line=>{
   const accountId=line.role==='grossWagesPayable'?x.payable?.id:input.accounts[line.role];
   const account=x.accounts.find(a=>a.id===accountId);
   if(!account||account.accountType!==(line.role==='grossWagesPayable'?'liability':roles[line.role]))
    throw conflict('Choose an active account of the correct type for '+line.label+'.');
   return {...line,accountId:account.id};
  });
  if(new Set(selected.map(a=>a.accountId)).size!==selected.length)
   throw conflict('Use distinct accounts for each settlement role; do not mix gross wages and tax liabilities.');
  await c.query('SELECT assert_accounting_date_open($1,$2::date)',[x.entity,x.p.pay_date]);
  const j=(await c.query<{id:string}>(`INSERT INTO journal_entries(legal_entity_id,business_unit_id,entry_number,entry_date,
   description,source_type,source_id,created_by_user_id) VALUES($1,$2,$3,$4,$5,'payroll_payment_settlement',$6,$7) RETURNING id`,
    [x.entity,unit,'PAY-SETTLE-'+paymentId,x.p.pay_date,'Recorded payroll settlement; employee net paid and employer tax accrual',paymentId,user])).rows[0]!;
  for(const l of selected)await c.query(`INSERT INTO journal_lines(journal_entry_id,account_id,debit_cents,credit_cents,memo)
    VALUES($1,$2,$3,$4,$5)`,[j.id,l.accountId,l.debitCents,l.creditCents,l.label]);
  await c.query("UPDATE journal_entries SET status='posted' WHERE id=$1",[j.id]);
  await c.query(`INSERT INTO audit_log(actor_user_id,business_unit_id,action,resource_type,resource_id,metadata)
  VALUES($1,$2,'payroll.payment.settlement_posted','payroll_payment',$3,$4::jsonb)`,[user,unit,paymentId,JSON.stringify({journalId:j.id,evidenceReference:input.evidenceReference,accounts:input.accounts})]);
  return{data:{journalId:j.id,status:'posted',bankTransferInitiated:false,taxRemittanceInitiated:false}};
 });
}
