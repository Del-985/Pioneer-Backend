import {noSsn,ssnNotice} from './personnel-safety.js';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {pool} from '../../db/pool.js';
import {HttpError} from '../../lib/http-error.js';
import {assertBusinessUnitPermission} from '../access/authorization.service.js';

const conflict=(message:string)=>new HttpError(409,'PAYROLL_REMITTANCE_REVIEW_REQUIRED',message);
const roleLabels={federalPayrollTax:'Federal income, Social Security and Medicare payable',federalUnemployment:'FUTA payable',ohioIncomeTax:'Ohio income tax payable',toledoIncomeTax:'Toledo income tax payable',schoolDistrictTax:'School district income tax payable',ohioUnemployment:'Ohio unemployment payable'} as const;
type Role=keyof typeof roleLabels;
export function remittanceRole(authority:string,form:string):Role|null{
 if(authority==='irs'){
  if(/^(form\s+)?941(?:\s|$)/i.test(form))return 'federalPayrollTax';
  if(/^(form\s+)?940(?:\s|$)/i.test(form))return 'federalUnemployment';
  return null;
 }
 return ({ohio:'ohioIncomeTax',toledo:'toledoIncomeTax',school_district:'schoolDistrictTax',odjfs:'ohioUnemployment'} as Record<string,Role>)[authority]??null;
}
export const remittanceSchema=z.object({liabilityAccountId:z.string().uuid(),cashAccountId:z.string().uuid(),
 verifiedAccounts:z.literal(true),verifiedNotAlreadyPosted:z.literal(true),verifiedPeriodAllocation:z.literal(true),
 evidenceReference:z.string().trim().min(12).max(500).refine(noSsn,ssnNotice)}).strict();
async function tx<T>(fn:(c:PoolClient)=>Promise<T>){const c=await pool.connect();try{await c.query('BEGIN');const v=await fn(c);await c.query('COMMIT');return v;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
async function load(c:PoolClient,unit:string,id:string){
 const entity=(await c.query("SELECT u.legal_entity_id FROM business_units u JOIN legal_entities e ON e.id=u.legal_entity_id WHERE u.id=$1 AND u.status='active' FOR UPDATE OF e,u",[unit])).rows[0]?.legal_entity_id;
 if(!entity)throw new HttpError(404,'BUSINESS_NOT_FOUND','Active business not found.');
 const r=(await c.query('SELECT *,period_start::text,period_end::text,completed_on::text,amount_cents::text FROM payroll_tax_external_records WHERE id=$1 AND legal_entity_id=$2 AND business_unit_id=$3',[id,entity,unit])).rows[0];
 if(!r)throw new HttpError(404,'TAX_RECORD_NOT_FOUND','Tax record not found.');
 const journal=(await c.query("SELECT id,status FROM journal_entries WHERE source_type='payroll_tax_remittance' AND source_id=$1 AND legal_entity_id=$2 AND business_unit_id=$3",[id,entity,unit])).rows[0]??null;
 const blockers:string[]=[];const role=remittanceRole(r.authority,r.form_name),amount=Number(r.amount_cents);
 if(r.kind!=='remittance'||!Number.isSafeInteger(amount)||amount<=0)blockers.push('Only positive, already-completed tax payments can be posted.');
 if(!role)blockers.push('Unrecognized tax type. IRS records must explicitly identify Form 941 or Form 940.');
 if(journal)blockers.push('A journal is already linked to this tax record. Review it in Books.');
 if(r.period_end.slice(0,4)!==r.period_start.slice(0,4))blockers.push('Reconcile cross-year tax allocations manually.');
 const other=(await c.query('SELECT 1 FROM payroll_payments WHERE legal_entity_id=$1 AND business_unit_id<>$2 AND pay_date BETWEEN $3 AND $4 LIMIT 1',[entity,unit,r.period_start,r.period_end])).rows;
 if(other.length)blockers.push('Multiple business units have wages in this period. Allocate the employer-wide payment manually in Books.');
 const unpaid=(await c.query(`SELECT 1 FROM payroll_payments p LEFT JOIN payroll_payment_reversals v ON v.payment_id=p.id
 LEFT JOIN journal_entries j ON j.source_type='payroll_payment_settlement' AND j.source_id=p.id AND j.status='posted'
 WHERE p.business_unit_id=$1 AND p.pay_date BETWEEN $2 AND $3 AND (j.id IS NULL OR v.id IS NOT NULL) LIMIT 1`,[unit,r.period_start,r.period_end])).rows;
 if(unpaid.length)blockers.push('Post and reconcile all wage settlements in this period before posting the tax payment.');
 const accounts=(await c.query("SELECT id,code,name,account_type AS \"accountType\" FROM ledger_accounts WHERE legal_entity_id=$1 AND status='active' AND account_type IN ('asset','liability') ORDER BY code",[entity])).rows;
 // Require credits from this exact tax role, payment period and business, excluding reversed wages.
 const credits=role?(await c.query(`SELECT l.account_id,coalesce(sum(l.credit_cents-l.debit_cents),0)::text AS cents FROM journal_entries j
 JOIN journal_lines l ON l.journal_entry_id=j.id JOIN payroll_payments p ON p.id=j.source_id
 LEFT JOIN payroll_payment_reversals v ON v.payment_id=p.id
 WHERE j.legal_entity_id=$1 AND j.business_unit_id=$2 AND j.status='posted' AND j.source_type='payroll_payment_settlement'
 AND p.pay_date BETWEEN $3 AND $4 AND j.entry_date<=$5 AND v.id IS NULL AND l.memo=$6 GROUP BY l.account_id`,
 [entity,unit,r.period_start,r.period_end,r.completed_on,roleLabels[role]])).rows:[];
 // Conservatively subtract payments for any overlapping period; don't silently allocate across periods.
 const liabilities=[];
 for(const credit of credits){
  const acct=accounts.find(a=>a.id===credit.account_id&&a.accountType==='liability');if(!acct)continue;
  const used=(await c.query(`SELECT coalesce(sum(l.debit_cents-l.credit_cents),0)::text AS cents
   FROM journal_entries j JOIN journal_lines l ON l.journal_entry_id=j.id JOIN payroll_tax_external_records e ON e.id=j.source_id
   WHERE j.legal_entity_id=$1 AND j.business_unit_id=$2 AND j.source_type='payroll_tax_remittance' AND j.status='posted'
   AND l.account_id=$3 AND e.period_start<=$5 AND e.period_end>=$4`,[entity,unit,acct.id,r.period_start,r.period_end])).rows[0];
  const balance=(await c.query(`SELECT coalesce(sum(l.credit_cents-l.debit_cents),0)::text AS cents FROM journal_entries j
   JOIN journal_lines l ON l.journal_entry_id=j.id WHERE j.legal_entity_id=$1 AND j.business_unit_id=$2 AND j.status='posted' AND l.account_id=$3`,[entity,unit,acct.id])).rows[0];
  const outstanding=Math.min(Number(credit.cents)-Number(used.cents),Number(balance.cents));
  if(Number.isSafeInteger(outstanding)&&outstanding>=amount)liabilities.push({...acct,availableCents:outstanding});
 }
 if(!liabilities.length)blockers.push('No single active liability account has sufficient posted payroll tax credits for this period after recorded remittances. Reconcile Books manually.');
 return{entity,r,role,amount,journal,blockers,liabilities,cashAccounts:accounts.filter(a=>a.accountType==='asset')};
}
export async function remittancePreview(user:string,unit:string,id:string){await assertBusinessUnitPermission(user,unit,'payroll.payments.read');await assertBusinessUnitPermission(user,unit,'bookkeeping.read');
 return tx(async c=>{const x=await load(c,unit,id);return{data:{recordId:id,amountCents:x.amount,completedOn:x.r.completed_on,role:x.role,journal:x.journal,blockers:x.blockers,canPost:!x.blockers.length,liabilities:x.liabilities,cashAccounts:x.cashAccounts,bankTransferInitiated:false}};});
}
export async function postRemittance(user:string,unit:string,id:string,raw:z.input<typeof remittanceSchema>){const input=remittanceSchema.parse(raw);
 await assertBusinessUnitPermission(user,unit,'payroll.payments.record');await assertBusinessUnitPermission(user,unit,'bookkeeping.post');
 return tx(async c=>{const x=await load(c,unit,id);
 if(x.blockers.length)throw conflict(x.blockers.join(' '));
 if(!x.liabilities.some(a=>a.id===input.liabilityAccountId)||!x.cashAccounts.some(a=>a.id===input.cashAccountId))throw conflict('Choose an eligible liability account and verified payroll cash account.');
 await c.query('SELECT assert_accounting_date_open($1,$2::date)',[x.entity,x.r.completed_on]);
 const journal=(await c.query(`INSERT INTO journal_entries(legal_entity_id,business_unit_id,entry_number,entry_date,description,source_type,source_id,created_by_user_id)
 VALUES($1,$2,$3,$4,'Externally completed payroll tax payment','payroll_tax_remittance',$5,$6) RETURNING id`,[x.entity,unit,'TAX-REMIT-'+id,x.r.completed_on,id,user])).rows[0];
 await c.query(`INSERT INTO journal_lines(journal_entry_id,account_id,debit_cents,credit_cents,memo)
 VALUES($1,$2,$4,0,'Release reviewed payroll tax liability'),($1,$3,0,$4,'Externally completed tax payment')`,[journal.id,input.liabilityAccountId,input.cashAccountId,x.amount]);
 await c.query("UPDATE journal_entries SET status='posted' WHERE id=$1",[journal.id]);
 await c.query(`INSERT INTO audit_log(actor_user_id,business_unit_id,action,resource_type,resource_id,metadata)
 VALUES($1,$2,'payroll.tax.remittance_posted','payroll_tax_external_record',$3,$4::jsonb)`,[user,unit,id,JSON.stringify({journalId:journal.id,...input})]);
 return{data:{journalId:journal.id,status:'posted',bankTransferInitiated:false,taxRemittanceInitiated:false}};
 });}
