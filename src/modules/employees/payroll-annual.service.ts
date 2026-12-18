import {w2Identity} from './personnel.service.js';
import {noSsn,ssnNotice} from './personnel-safety.js';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {pool} from '../../db/pool.js';
import {HttpError} from '../../lib/http-error.js';
import {assertLegalEntityPermission} from '../access/authorization.service.js';
import {filingSource} from './payroll-filing.service.js';
import {annualFigures,type AnnualPayment} from './payroll-annual-math.js';
import {officialAnnualFormSchema} from './payroll-annual-form-input.js';
import {official940,officialW2,officialW3,officialToledoW3} from './payroll-annual-form-pdf.js';
import {w2LocalRows,form940Figures,toledoFormFigures} from './payroll-annual-form-math.js';
const yearSchema=z.union([z.literal(2026),z.literal(2027)]);
export const annualInputSchema=z.object({year:yearSchema,allWagesIncluded:z.literal(true),ordinaryOhioToledoPayroll:z.literal(true),
 identityAndWageClassificationVerified:z.literal(true),futaFullCreditVerified:z.boolean(),
 qualifiedOvertime:z.array(z.object({personKey:z.string().uuid(),premiumCents:z.number().int().min(0).max(5000000000),evidence:z.string().trim().min(12).max(500).refine(noSsn,ssnNotice)}).strict()).max(10000),
 reviewReference:z.string().trim().min(12).max(500).refine(noSsn,ssnNotice)}).strict().refine(x=>new Set(x.qualifiedOvertime.map(x=>x.personKey)).size===x.qualifiedOvertime.length,'Duplicate overtime reviews');
type Input=z.infer<typeof annualInputSchema>;
const fail=(message:string)=>new HttpError(409,'ANNUAL_PAYROLL_REVIEW_REQUIRED',message);
const closed=(year:number)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'}).format(new Date())>year+'-12-31';
async function scope(user:string,unit:string){const row=(await pool.query('SELECT legal_entity_id FROM business_units WHERE id=$1',[unit])).rows[0];
 if(!row)throw new HttpError(404,'BUSINESS_NOT_FOUND','Business not found');await assertLegalEntityPermission(user,row.legal_entity_id,'payroll.filing.prepare');return row.legal_entity_id as string;}
async function tx<T>(fn:(c:PoolClient)=>Promise<T>){const c=await pool.connect();try{await c.query('BEGIN');const value=await fn(c);await c.query('COMMIT');return value;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
function canonical(x:any):any{if(Array.isArray(x))return x.map(canonical);if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));return x;}
const hash=(x:unknown)=>createHash('sha256').update(JSON.stringify(canonical(x))).digest('hex');
async function source(c:PoolClient,entity:string,year:number){return filingSource(c,entity,year+'-01-01',year+'-12-31',true);}
function calculate(s:Awaited<ReturnType<typeof source>>,input:Input){
 const payments:AnnualPayment[]=s.payments.filter(p=>!p.reversal_id).map(p=>{
 const st=p.statement,a=st.amounts;
 return{id:p.id,personKey:p.person_key,name:st.employeeName,payDate:p.pay_date,gross:a.gross_cents,federal:a.federal_income_cents,ss:a.social_security_cents,medicare:a.medicare_cents,additional:a.additional_medicare_cents,
  ohio:a.ohio_income_cents,toledo:a.toledo_income_cents,school:a.school_income_cents,district:st.schoolDistrictCode,schoolBasis:st.schoolDistrictBasis,futa:a.employer_futa_cents,ohioUi:a.employer_ohio_ui_cents,
  employerSs:a.employer_social_security_cents,employerMedicare:a.employer_medicare_cents,
  overtime:st.earnings.reduce((n:number,x:any)=>n+x.overtimeCents,0),priorSs:Number(p.prior_social_security_wages_cents),priorMedicare:Number(p.prior_medicare_wages_cents),
  priorFuta:Number(p.prior_futa_wages_cents),priorUi:Number(p.prior_ohio_ui_wages_cents)};
 });
 const figures=annualFigures(payments,input.year,Object.fromEntries(input.qualifiedOvertime.map(x=>[x.personKey,x.premiumCents])));
 const blockers=[...figures.blockers];
 if(s.outstanding.length)blockers.push('Resolve all unpaid withholding lines for this year.');
 if(s.providers.length)blockers.push('Provider-paid wages require reconciliation outside this ordinary-payroll worksheet.');
 if(s.payments.some(p=>p.reversal_id))blockers.push('Reversed wages require independent tax correction review.');
 if(s.payments.some(p=>p.statement.amounts.voluntary_deductions_cents))blockers.push('Verify deductions and their W-2 treatment separately; this worksheet only supports ordinary gross taxable wages.');
 if(!input.futaFullCreditVerified&&figures.futa.taxableWages)blockers.push('Verify timely state unemployment contributions, full FUTA credit eligibility, and any credit reduction before relying on the 0.6% illustration.');
 if(s.records.some(r=>r.kind==='filing'&&(/^(form\s+)?940(?:\s|$)|^w-?[23](?:\s|$)/i.test(r.form_name))))blockers.push('An annual filing is already logged; review amendments separately.');
 const futaDeposits=s.records.filter(r=>r.kind==='remittance'&&r.authority==='irs'&&/^(form\s+)?940(?:\s|$)/i.test(r.form_name)&&r.period_start>=input.year+'-01-01'&&r.period_end<=input.year+'-12-31');
 return{year:input.year,version:'annual-ordinary-wages-v1',employerName:s.name,units:s.units,figures,blockers:[...new Set(blockers)],
  futaRecordedDepositCents:futaDeposits.reduce((n,r)=>n+Number(r.amount_cents),0),externalRecords:s.records,paymentIds:payments.map(x=>x.id),
  scope:'Employer-wide ordinary Ohio resident, Toledo workplace wages. Prepare the annual worksheet, then generate supported year-specific forms from the reviewed packet.',
  conditions:'Confirm legal names, SSNs, addresses, W-2 box treatment, annual reconciliation, deposits and tax adjustments independently. No SSNs are included in the saved packet. Official forms require a closed, reviewed, current packet and confirmed identity; SSA and Ohio electronic submission remain separate.'};
}
async function audit(c:PoolClient,user:string,entity:string,id:string,action:string){await c.query("INSERT INTO audit_log(actor_user_id,legal_entity_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,'payroll_annual_packet',$4,'{}')",[user,entity,action,id]);}
export async function annualContext(user:string,unit:string,year:number){yearSchema.parse(year);const entity=await scope(user,unit);return tx(async c=>{
 const s=await source(c,entity,year);const persons=new Map<string,{personKey:string;name:string;overtimeGross:number}>();
 for(const p of s.payments.filter(p=>!p.reversal_id)){
  const x=persons.get(p.person_key)??{personKey:p.person_key,name:p.statement.employeeName,overtimeGross:0};
  x.overtimeGross+=p.statement.earnings.reduce((n:number,e:any)=>n+e.overtimeCents,0);persons.set(p.person_key,x);}
 return{data:{year,employerName:s.name,paymentCount:s.payments.filter(p=>!p.reversal_id).length,persons:[...persons.values()]}};
});}
export async function prepareAnnual(user:string,unit:string,raw:z.input<typeof annualInputSchema>){const input=annualInputSchema.parse(raw),entity=await scope(user,unit);return tx(async c=>{
 const s=await source(c,entity,input.year),snapshot=calculate(s,input);
 const r=await c.query('INSERT INTO payroll_annual_packets(legal_entity_id,created_from_business_unit_id,tax_year,inputs,source_digest,snapshot,created_by_user_id) VALUES($1,$2,$3,$4::jsonb,$5,$6::jsonb,$7) RETURNING id',[entity,unit,input.year,JSON.stringify(input),hash(s),JSON.stringify(snapshot),user]);
 const id=r.rows[0].id;await audit(c,user,entity,id,'payroll.annual.prepared');return{data:{id,...snapshot,status:'draft'}};
});}
export async function listAnnual(user:string,unit:string){const entity=await scope(user,unit);return{data:(await pool.query('SELECT p.id,p.tax_year,p.created_at,r.reviewed_at FROM payroll_annual_packets p LEFT JOIN payroll_annual_reviews r ON r.packet_id=p.id WHERE p.legal_entity_id=$1 ORDER BY p.created_at DESC LIMIT 100',[entity])).rows};}
async function load(c:PoolClient,entity:string,id:string){const p=(await c.query('SELECT p.*,r.reviewed_at FROM payroll_annual_packets p LEFT JOIN payroll_annual_reviews r ON r.packet_id=p.id WHERE p.legal_entity_id=$1 AND p.id=$2',[entity,id])).rows[0];if(!p)throw new HttpError(404,'ANNUAL_NOT_FOUND','Annual packet not found');return p;}
export async function annualDetail(user:string,unit:string,id:string){const entity=await scope(user,unit);return tx(async c=>{const p=await load(c,entity,id),s=await source(c,entity,p.tax_year);
 return{data:{id,...p.snapshot,inputs:p.inputs,stale:hash(s)!==p.source_digest,periodClosed:closed(p.tax_year),status:p.reviewed_at?'reviewed':'draft',reviewedAt:p.reviewed_at,filed:false}};
});}
export async function reviewAnnual(user:string,unit:string,id:string){const entity=await scope(user,unit);return tx(async c=>{
 await c.query('SELECT id FROM legal_entities WHERE id=$1 FOR UPDATE',[entity]);const p=await load(c,entity,id),s=await source(c,entity,p.tax_year);
 if(hash(s)!==p.source_digest)throw fail('Payroll or tax evidence changed. Prepare a new packet.');
 if(!closed(p.tax_year))throw fail('The tax year is still open.');
 if(p.snapshot.blockers.length)throw fail(p.snapshot.blockers.join(' '));
 await c.query('INSERT INTO payroll_annual_reviews(packet_id,reviewed_by_user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,user]);
 await audit(c,user,entity,id,'payroll.annual.reviewed');return{data:{id,status:'reviewed',filed:false}};
});}

// Official downloads are generated in memory from recognized source evidence and
// just-in-time identity input. Never store or log employee SSNs or addresses here.
export async function downloadOfficialAnnual(user:string,unit:string,id:string,raw:unknown){
 const lookup=z.object({kind:z.literal('form-w2'),employee:z.strictObject({personKey:z.string().uuid(),fromPersonnel:z.literal(true),password:z.string().min(1).max(512),otp:z.string().regex(/^\d{6}$/)})}).safeParse(raw);
 const entity=await scope(user,unit);
 if(lookup.success)await assertLegalEntityPermission(user,entity,'personnel.private');
 return tx(async c=>{
 const value=lookup.success?{...raw as object,employee:await w2Identity(c,user,entity,lookup.data.employee.personKey,lookup.data.employee.password,lookup.data.employee.otp)}:raw;
 const result=officialAnnualFormSchema.safeParse(value);
 if(!result.success)throw new HttpError(400,'ANNUAL_FORM_INPUT_INVALID','Verify all required identity, account and form-specific reconciliation inputs. Form generation was blocked.');
 const input=result.data;
  await c.query('SELECT id FROM legal_entities WHERE id=$1 FOR UPDATE',[entity]);
  const p=await load(c,entity,id),s=await source(c,entity,p.tax_year);
  if(hash(s)!==p.source_digest)throw fail('Payroll or tax evidence changed. Prepare a new packet.');
  if(!p.reviewed_at||!closed(p.tax_year)||p.snapshot.blockers.length)throw fail('Review a complete closed-year packet before generating official forms.');
  // Recalculate, rather than relying on a historical snapshot with outdated rule assumptions.
  const current=calculate(s,annualInputSchema.parse(p.inputs));
  if(current.blockers.length||p.snapshot.version!==current.version||hash(current.figures)!==hash(p.snapshot.figures))
   throw fail('Annual figures or preparation rules changed. Prepare and review a fresh packet.');
  if(s.payments.some(r=>Number(r.statement?.amounts?.reimbursement_cents??0)!==0))
   throw fail('Payroll includes reimbursements. Verify their official return treatment separately before generating these ordinary-wage forms.');
  const year=p.tax_year,packet={year,employerName:current.employerName,figures:current.figures,externalRecords:current.externalRecords};
  let filename:string,pdf:Uint8Array;
  if(input.kind==='form-940'){
   if(year!==2026)throw fail('The official 2027 Form 940 is not yet installed.');
   if(!p.inputs.futaFullCreditVerified&&current.figures.futa.taxableWages)throw fail('Full FUTA credit eligibility must be independently verified.');
   try{form940Figures(packet.figures,packet.externalRecords,year,input.priorCreditCents);}
   catch{throw fail('FUTA amounts, accruals or deposit periods require reconciliation before official Form 940 generation.');}
   filename='Form-940-'+year+'-unsigned.pdf';
   try{pdf=await official940(packet,input);}catch{throw fail('The verified data did not fit the official Form 940 template. Check identity and field lengths.');}
  }else if(input.kind==='form-w2'){
   const person=packet.figures.people.find(r=>r.personKey===input.employee.personKey);
   if(!person)throw new HttpError(404,'ANNUAL_PERSON_NOT_FOUND','Employee is not part of the reviewed annual packet.');
   if(!input.employer.ohioAccount)throw fail('Enter the verified Ohio employer withholding account ID.');
   try{w2LocalRows(person);}catch{throw fail('This employee requires additional local W-2 rows. Prepare these separately without omitting any locality.');}
   filename='Form-W2-'+year+'-'+(input.copy==='employee'?'employee-copies':'employer-local-copies')+'.pdf';
   try{pdf=await officialW2(packet,input);}catch{throw fail('The verified data did not fit the official Form W-2. Check names, addresses, and account field lengths.');}
  }else if(input.kind==='form-w3'){
   if(!packet.figures.people.length)throw fail('There are no W-2 statements to transmit for this employer and year.');
   if(!input.employer.ohioAccount)throw fail('Enter the verified Ohio employer withholding account ID.');
   try{packet.figures.people.forEach(w2LocalRows);}catch{throw fail('An employee has additional local W-2 rows; prepare and reconcile those statements before W-3.');}
   filename='Form-W3-'+year+'-informational-DO-NOT-FILE.pdf';
   try{pdf=await officialW3(packet,input);}catch{throw fail('The verified data did not fit the official Form W-3 template. Check identity and field lengths.');}
  }else{
   if(year!==2026)throw fail('The official 2027 Toledo W-3 is not yet installed.');
   try{toledoFormFigures(packet.figures,packet.externalRecords,year);packet.figures.people.forEach(w2LocalRows);}
   catch{throw fail('Reconcile Toledo remittances to individual withholding months and local W-2 statements before generating the return.');}
   filename='Toledo-W3-'+year+'-unsigned.pdf';
   try{pdf=await officialToledoW3(packet,input);}catch{throw fail('The verified data did not fit the official Toledo W-3 template. Check identity and field lengths.');}
  }
  // No identity input or document bytes are written to the database.
  await audit(c,user,entity,id,'payroll.annual.form_downloaded.'+input.kind);
  return{filename,pdf};
 });
}
