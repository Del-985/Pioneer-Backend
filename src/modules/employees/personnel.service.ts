import {createHmac,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {pool} from '../../db/pool.js';
import {HttpError} from '../../lib/http-error.js';
import {assertBusinessUnitPermission} from '../access/authorization.service.js';
import {storeElection} from './payroll-tax.service.js';
import {append,auditAccess,latest,readRecord,reauth,sha256,todayLocal,unavailable,vaultKey,type Employment} from './personnel-vault.js';
import {applyTax,certs,checked,fullName,i9,identity,it4,payment,report,review,setup,street,w4,type Identity} from './personnel-input.js';
import {editions,official,type FormKind} from './personnel-forms.js';

const uuid=z.string().uuid();
const denied=()=>new HttpError(403,'PERSONNEL_ACCESS_DENIED','This personnel action is unavailable.');
const stale=()=>unavailable('This record has changed. Refresh and review the current version.');
const envelope=z.strictObject({action:z.enum(['identity','verify','preview','sign','setup','payment','ack','reveal','tax','report','filed','paper','depositReview']),
 cycle:uuid,kind:z.string().max(32).optional(),id:uuid.optional(),payload:z.unknown().optional(),
 password:z.string().max(512).default(''),otp:z.string().max(20).default(''),
 accepted:z.boolean().optional(),signature:z.string().trim().max(140).optional(),token:z.string().max(100).optional()});
type Command=z.infer<typeof envelope>;
const plus=(date:string,n:number,weekdays=false)=>{
 const d=new Date(date+'T12:00:00Z');
 while(n>0){d.setUTCDate(d.getUTCDate()+1);if(!weekdays||![0,6].includes(d.getUTCDay()))n--;}
 return d.toISOString().slice(0,10);
};
const years=(date:string,n:number)=>{const d=new Date(date+'T12:00:00Z');d.setUTCFullYear(d.getUTCFullYear()+n);return d.toISOString().slice(0,10);};
const restricted=new Set(['setup','verify','report','filed','paper','tax','depositReview']);
const selfKinds=new Set(['identity','w4','it4','i9','review','payment','ack','paperI9','paperW4','paperIT4']);
const policyKeys=['handbook','safety','equipment','leave'] as const;
const policyList=(s:any)=>Object.fromEntries(policyKeys.map(k=>[k,s?.[k]||'']));
const getEmployment='SELECT e.id,e.business_unit_id AS unit,e.onboarding_cycle AS cycle,e.hire_date::text AS hire,e.termination_date::text AS separated,e.status,e.user_id,e.display_name,e.payroll_person_id,u.legal_entity_id AS entity,l.legal_name AS employer,(SELECT hourly_cents::text FROM payroll_hourly_rates WHERE business_unit_id=u.id AND employee_id=e.id AND effective_on<=greatest(e.hire_date,current_date) ORDER BY effective_on DESC LIMIT 1) AS rate FROM employees e JOIN business_units u ON u.id=e.business_unit_id JOIN legal_entities l ON l.id=u.legal_entity_id ';
async function elections(c:PoolClient,e:Employment){
 return (await c.query('SELECT id,effective_on::text,federal_default,ohio_default,federal_exempt,federal_exemption_year,created_at FROM payroll_tax_elections WHERE employee_id=$1 AND (cycle=$2 OR (cycle IS NULL AND NOT EXISTS (SELECT 1 FROM employment_history WHERE employee_id=$1))) ORDER BY effective_on DESC,created_at DESC',[e.id,e.cycle])).rows;
}
async function overview(c:PoolClient,user:string,e:Employment,admin:boolean){
 const records=(await c.query<{kind:string;id:string;at:Date;current:boolean}>('SELECT kind,id,recorded_at AS at, cycle=$2 AS current FROM personnel_records WHERE employee_id=$1 ORDER BY recorded_at DESC',[e.id,e.cycle])).rows;
 const current=records.filter(r=>r.current);
 const find=(...k:string[])=>current.find(r=>k.includes(r.kind));
 const read=async(...k:string[])=>{const r=find(...k);return r?(await readRecord(c,user,e,r.id,'status')).value:null;};
 const profile=await read('identity'),verified=await read('verify'),s=await read('setup'),pay=await read('payment'),a=await read('ack');
 const f=find('w4','paperW4'),o=find('it4','paperIT4'),section=find('i9'),signed=find('review','paperI9');
 const last=await read('review','paperI9'),filing=await read('filed'),applied=await read('tax');
 const validId=!!profile?.ssn&&verified?.id===find('identity')?.id;
 const matched=(r:any)=>!!r&&r.identity===find('identity')?.id;
 const eligibility=matched(last)&&(signed?.kind==='paperI9'?(!section||signed.at>section.at):last.fields.sectionId===section?.id)&&last.hire===e.hire;
 const previous=(await c.query('SELECT separated::text FROM employment_history WHERE employee_id=$1 ORDER BY separated DESC LIMIT 1',[e.id])).rows[0]?.separated;
 const reportDue=e.hire&&(!previous||e.hire>=plus(previous,60))?plus(e.hire,20):null;
 const tax=(await elections(c,e))[0];
 const pendingTax=[f,o].some(r=>r&&(!tax||r.at>tax.created_at))||!!(applied?.election===tax?.id&&applied&&!matched(applied));
 const renewal=tax?.federal_exempt?(tax.federal_exemption_year+1)+'-02-15':null;
 const companyPolicies=policyList(s);
 const deposit=await read('depositReview');
 const completed=!!(filing&&matched(filing)&&filing.hire===e.hire);
 const checklist=[
  ['Hire Date and Active Pay Rate',!!e.hire&&Number(e.rate)>0,null],
  ['Offer and Employment Terms',!!s,null],
  ['Payroll Identity',!!profile?.ssn,null],
  ['Identity Review',validId,null],
  ['Emergency Contact',!!(profile?.emergencyName&&profile.emergencyPhone),null],
  ['Federal W-4',!!f,e.hire],
  ['Ohio IT 4',!!o,e.hire],
  ['Payroll Withholding',!!tax&&!pendingTax,null],
  ['I-9 Employee Section',eligibility||matched(await read('i9')),e.hire],
  ['I-9 Employer Review',eligibility,e.hire?(s?.shortHire?e.hire:plus(e.hire,3,true)):null],
  ['Payment Preference',!!pay,null],
  ['Policies and Equipment',!!a&&a.policyHash===sha256(JSON.stringify(companyPolicies)),null],
  ...(admin?[['Employee Portal',!!e.user_id,null],['Ohio Workers’ Compensation Coverage',!!s?.bwc,e.hire],
   ...(reportDue?[['Ohio New Hire Report',completed,reportDue]]:[]),
   ...(pay?.fields.method==='deposit'?[['Deposit Authorization Review',deposit?.id===find('payment')?.id,null]]:[]),
   ...(renewal?[['Exempt W-4 Renewal',false,renewal]]:[]),
   ...(last?.fields.reverify?[['I-9 Reverification Review',false,last.fields.reverify]]:[])]:[]),
 ].map(([label,done,due])=>({label,done,due,late:!!(!done&&due&&String(due)<todayLocal())}));
 const history=records.filter(r=>admin||(r.current&&selfKinds.has(r.kind)));
 const audit=admin?(await c.query('SELECT a.action,a.accessed_at AS at,u.display_name AS actor FROM personnel_access a JOIN users u ON u.id=a.actor WHERE employee_id=$1 AND action NOT LIKE $2 ORDER BY a.id DESC LIMIT 40',[e.id,'status.%'])).rows:undefined;
 await auditAccess(c,user,e.id,'checklist');
 return {cycle:e.cycle,hire:e.hire,name:e.display_name,employer:e.employer,rate:e.rate,day:todayLocal(),certs,editions,checklist,history,audit,policies:companyPolicies,
  last4:profile?.ssn?.slice(-4)||null,pending:!!profile?.pending,verified:validId,configured:!!s,everify:!!s?.everify,
  method:pay?.fields.method,accountEnd:pay?.fields.account?.slice(-4),identityId:find('identity')?.id,sectionId:section?.id,policyVersion:sha256(JSON.stringify(companyPolicies)),
  ...(admin?{setup:s,previous,reportDue,completed,eligible:eligibility,federal:f?.kind,ohio:o?.kind,w4Id:f?.id||null,it4Id:o?.id||null,
   tax:tax&&{date:tax.effective_on,federalDefault:tax.federal_default,ohioDefault:tax.ohio_default,pendingTax},
   retention:{i9:e.hire&&e.separated?[years(e.hire,3),years(e.separated,1)].sort().at(-1):null,
    taxReview:e.separated?years(e.separated,4):null}}:{})};
}
function challenge(bound:unknown,deadline:number){
 const key=vaultKey();
 try{return deadline+'.'+createHmac('sha256',key).update(JSON.stringify(['onboarding preview',deadline,bound])).digest('hex');}
 finally{key.fill(0);}
}
function consent(cmd:Command,name:string){
 if(!cmd.accepted||!cmd.signature||cmd.signature!==name)throw unavailable('Review the attestation and type the exact name shown to sign.');
}
async function forms(c:PoolClient,user:string,e:Employment,cmd:Command,admin:boolean){
 const k=checked(z.enum(['w4','it4','i9','review']),cmd.kind);
 if(admin!==(k==='review'))throw denied();
 const day=todayLocal();
 if(k==='w4'&&!day.startsWith('2026'))throw unavailable('The installed W-4 covers 2026 only. Use a final current-year paper certificate.');
 if((k==='i9'||k==='review')&&day>'2027-05-31')throw unavailable('Check for the new Form I-9 edition before proceeding.');
 const d=checked({w4,it4,i9,review}[k],cmd.payload);
 const record=await latest(c,user,e,'identity','prepare');
 if(!record)throw unavailable('Save payroll identity first.');
 const p:Identity=record.value;
 const cfg=(await latest(c,user,e,'setup','prepare'))?.value;
 if((k==='w4'||k==='it4')&&!p.ssn)throw unavailable('An assigned SSN is required for the withholding certificate.');
 if(k==='i9'||k==='review'){
  if(!cfg||!e.hire)throw unavailable('Have the employer confirm the accepted offer and hire date first.');
  if('includeSSN' in d&&((d.includeSSN&&!p.ssn)||(cfg.everify&&p.ssn&&!d.includeSSN)))throw unavailable('Check the I-9 SSN choice and E-Verify setting.');
 }
 const source=k==='review'?await latest(c,user,e,'i9','examine'):null;
 if('sectionId' in d&&(!source||source.id!==d.sectionId||source.value.identity!==record.id))throw unavailable('Review the latest Section 1 for this identity.');
 const name='examiner' in d?d.examiner:fullName(p);
 const previous=(await c.query('SELECT id FROM personnel_records WHERE employee_id=$1 AND cycle=$2 AND kind=$3 ORDER BY recorded_at DESC LIMIT 1',[e.id,e.cycle,k])).rows[0]?.id;
 const preview=await official(k,p,e,d,'',day,source?.value.pdf);
 const info={fields:d,identity:record.id,hire:e.hire,day,edition:editions[k],attestation:certs[k],previewHash:sha256(preview)};
 const bound=[e.unit,e.id,e.cycle,user,k,name,previous,info];
 if(cmd.action==='preview'){
  await auditAccess(c,user,e.id,'preview.'+k,record.id);
  return {pdf:preview.toString('base64'),signatureName:name,attestation:certs[k],token:challenge(bound,Date.now()+600000)};
 }
 const token=cmd.token||'',expires=Number(token.split('.')[0]),expected=challenge(bound,expires);
 if(!Number.isSafeInteger(expires)||expires<Date.now()||Buffer.byteLength(token)!==expected.length||!timingSafeEqual(Buffer.from(token),Buffer.from(expected)))throw stale();
 consent(cmd,name);
 const bytes=await official(k,p,e,d,name,day,source?.value.pdf);
 const signedAt=new Date().toISOString(),digest=sha256(bytes);
 const id=await append(c,user,e,k,{...info,signature:name,signedAt,digest,pdf:bytes.toString('base64')});
 return {id,digest,signedAt,pdf:bytes.toString('base64')};
}
async function apply(c:PoolClient,user:string,e:Employment,cmd:Command){
 const input=checked(applyTax,cmd.payload);
 const choose=async(k:string,paper:string)=>{
  const r=(await c.query('SELECT id FROM personnel_records WHERE employee_id=$1 AND cycle=$2 AND kind IN ($3,$4) ORDER BY recorded_at DESC LIMIT 1',[e.id,e.cycle,k,paper])).rows[0];
  return r?readRecord(c,user,e,r.id,'withholding'):null;
 };
 const f=await choose('w4','paperW4'),o=await choose('it4','paperIT4');
 if(input.w4Id!==(f?.id||null)||input.it4Id!==(o?.id||null))throw stale();
 const federal=input.federal==='missing',ohio=input.ohio==='missing';
 const prior=await elections(c,e);
 if((federal&&(f||prior.some(r=>!r.federal_default)))||(ohio&&(o||prior.some(r=>!r.ohio_default))))
  throw unavailable('A signed certificate is already on file. Review it before applying withholding.');
 if((!federal&&!f)||(!ohio&&!o))throw unavailable('Save the signed certificate or explicitly confirm it is missing.');
 const p=await latest(c,user,e,'identity','withholding');
 if([f,o].some(x=>x&&x.value.identity!==p?.id))throw unavailable('The identity has changed. Review and update the affected certificates.');
 const a=f?.value.fields,b=o?.value.fields;
 if(b&&b.code!==input.code)throw unavailable('The verified district differs from the IT 4. Resolve the discrepancy first.');
 const year=Number(f?.value.edition??input.effectiveOn.slice(0,4));
 const saved=await storeElection(c,user,e.unit,{
  employeeId:e.id,effectiveOn:input.effectiveOn,w4FormYear:year,federalStatus:a?.status||'single',federalExempt:a?.exempt||false,
  ...(a?.exempt?{federalExemptionYear:year}:{}),federalTwoJobs:a?.twoJobs||false,
  federalStep3CreditsCents:a?.credits||0,federalStep4aIncomeCents:a?.income||0,federalStep4bDeductionsCents:a?.deductions||0,federalStep4cExtraCents:a?.extra||0,
  ohioIt4Exemptions:b?b.self+b.spouse+b.dependents:0,ohioExtraCents:b?.extra||0,schoolDistrictCode:input.basis==='none'?'none':input.code,
  schoolDistrictBasis:input.basis,schoolDistrictRateBps:input.rate,toledoWorkplaceConfirmed:true,verifiedSchoolDistrict:true,
  signedFederalW4OnFile:!federal,signedOhioIt4OnFile:!ohio,
  recordReference:'Onboarding review '+(federal?'federal default':'signed W-4')+' / '+(ohio?'Ohio default':'signed IT 4'),
 },federal,ohio,true);
 return append(c,user,e,'tax',{...input,identity:p?.id,election:saved.data.id});
}
async function archive(c:PoolClient,user:string,e:Employment,cmd:Command,record:string){
 const kind=checked(z.enum(['paperW4','paperIT4','paperI9','other']),cmd.kind);
 const v=checked(z.strictObject({pdf:z.string().min(64).max(5600000).regex(/^[a-zA-Z0-9+/]+={0,2}$/),fields:z.unknown(),reviewed:z.literal(true),
  signedOn:z.string().date().refine(s=>s<=todayLocal(),'The signature date cannot be in the future.')}),cmd.payload);
 const bytes=Buffer.from(v.pdf,'base64');
 if(bytes.length>4194304||bytes.subarray(0,5).toString()!=='%PDF-'||!bytes.subarray(-1024).includes('%%EOF')||
   /\/(JavaScript|JS|Launch|OpenAction|EmbeddedFile|RichMedia|XFA|Encrypt|AA)\b/i.test(bytes.toString('latin1')))
  throw unavailable('Use a static PDF scan up to 4 MB without scripts, attachments or password protection.');
 const fields=kind==='paperW4'?checked(w4,v.fields):kind==='paperIT4'?checked(it4,v.fields):kind==='paperI9'?
  checked(z.strictObject({bothSections:z.literal(true),originalsExamined:z.literal(true),reverify:z.string().date().or(z.literal(''))}),v.fields):
  checked(z.strictObject({title:z.string().trim().min(2).max(100)}),v.fields);
 return append(c,user,e,kind,{...v,fields,identity:record,hire:e.hire,edition:kind==='paperW4'?v.signedOn.slice(0,4):undefined,digest:sha256(bytes)});
}
async function perform(c:PoolClient,user:string,e:Employment,cmd:Command,admin:boolean):Promise<any>{
 const {action,kind,payload}=cmd;
 if(cmd.cycle!==e.cycle)throw stale();
 if((!admin&&restricted.has(action))||(admin&&(action==='ack'||action==='payment')))throw denied();
 if(e.status!=='active'&&!['reveal','paper','filed','report'].includes(action))throw unavailable('This employment is inactive.');
 if(action!=='sign')await reauth(c,user,cmd.password,cmd.otp,admin);
 if(action==='preview'||action==='sign')return forms(c,user,e,cmd,admin);
 if(action==='reveal'){
  const row=await readRecord(c,user,e,checked(uuid,cmd.id),'download');
  if(!admin&&(!selfKinds.has(row.kind)||row.cycle!==e.cycle))throw denied();
  return row;
 }
 if(action==='setup'){
  const d=checked(setup,payload);
  if(!e.hire)throw unavailable('Save the hire date on the employee record first.');
  return {id:await append(c,user,e,'setup',d)};
 }
 const current=await latest(c,user,e,'identity','check');
 if(action==='identity'){
  const d=checked(identity,payload);
  if(current?.value.ssn&&!d.ssn)throw unavailable('An assigned SSN is already on file.');
  if((current?.id??null)!==(cmd.id??null))throw stale();
  return {id:await append(c,user,e,'identity',d)};
 }
 if(action==='tax')return {id:await apply(c,user,e,cmd)};
 if(!current)throw unavailable('Save the employee identity first.');
 const p:Identity=current.value;
 if(action==='verify'){
  if(!p.ssn||current.id!==cmd.id||!cmd.accepted)throw unavailable('Review and confirm the latest assigned SSN and legal identity.');
  return {id:await append(c,user,e,'verify',{id:current.id})};
 }
 if(action==='paper')return {id:await archive(c,user,e,cmd,current.id)};
 if(action==='report'||action==='filed'){
  if(!e.hire||!p.ssn||(await latest(c,user,e,'verify'))?.value.id!==current.id)throw unavailable('Confirm hire date and verify the current identity first.');
  const meta={identity:current.id,hire:e.hire};
  if(action==='report'){
   const d=checked(report,payload);
   const bytes=await official('report',p,e,d,'',todayLocal());
   const pdf=bytes.toString('base64'),digest=sha256(bytes);
   const id=await append(c,user,e,'report',{...meta,pdf,digest,edition:editions.report});
   return {id,pdf,digest};
  }
  const d=checked(z.strictObject({date:z.string().date(),receipt:z.string().trim().min(3).max(120),submitted:z.literal(true)}),payload);
  if(d.date>todayLocal()||d.date<e.hire)throw unavailable('Enter the actual reporting date on or after the first day of work.');
  return {id:await append(c,user,e,'filed',{...meta,...d})};
 }
 if(action==='depositReview'){
  const pay=await latest(c,user,e,'payment');
  if(!cmd.accepted||!pay||pay.value.fields.method!=='deposit'||cmd.id!==pay.id)throw stale();
  return {id:await append(c,user,e,action,{id:pay.id,enabled:false})};
 }
 if(action==='ack'||action==='payment'){
  consent(cmd,fullName(p));
  const signed={signature:cmd.signature,attestation:certs[action],identity:current.id,signedAt:new Date().toISOString()};
  if(action==='payment')return {id:await append(c,user,e,action,{...signed,fields:checked(payment,payload),enabled:false})};
  const policy=policyList((await latest(c,user,e,'setup'))?.value),policyHash=sha256(JSON.stringify(policy));
  const a=checked(z.strictObject({policyVersion:z.string(),handbook:z.literal(true),equipment:z.literal(true),leave:z.literal(true),safety:z.literal(true)}),payload);
  if(!Object.values(policy).every(Boolean)||a.policyVersion!==policyHash)throw unavailable('Review all four current policy references first.');
  return {id:await append(c,user,e,action,{...signed,policy,policyHash})};
 }
 throw denied();
}
export async function onboarding(user:string,unit:string,employee:string|null,body?:unknown):Promise<any>{
 checked(uuid,unit);
 const admin=employee!==null;
 const cmd=body===undefined?null:checked(envelope,body);
 if(admin){
  checked(uuid,employee);
  await assertBusinessUnitPermission(user,unit,'personnel.review');
  if(cmd)await assertBusinessUnitPermission(user,unit,'personnel.private');
  if(cmd?.action==='tax')await assertBusinessUnitPermission(user,unit,'payroll.tax.manage');
 }
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  if(cmd?.action==='tax')await c.query('SELECT id FROM business_units WHERE id=$1 FOR UPDATE',[unit]);
  const rows=await c.query<Employment>(getEmployment+"WHERE e.business_unit_id=$1 AND u.status='active' AND "+
   (admin?'e.id=$2':"e.user_id=$2 AND e.status='active'")+' FOR UPDATE OF e',[unit,employee??user]);
  const e=rows.rows[0];if(!e||rows.rowCount!==1)throw denied();
  const data=cmd?await perform(c,user,e,cmd,admin):await overview(c,user,e,admin);
  await c.query('COMMIT');return {data};
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
}
export async function w2Identity(c:PoolClient,user:string,entity:string,personKey:string,password:string,otp:string){
 await reauth(c,user,password,otp,true);
 const employments=(await c.query<Employment>(getEmployment+'WHERE u.legal_entity_id=$1 AND e.payroll_person_id=$2 ORDER BY e.hire_date DESC NULLS LAST FOR SHARE OF e',[entity,personKey])).rows;
 let selected:Identity|undefined;
 for(const e of employments){
  const r=await latest(c,user,e,'identity','w2');
  if(!r)continue;
  if(!r.value.ssn||(await latest(c,user,e,'verify','w2'))?.value.id!==r.id)throw unavailable('Review the current payroll identity before using it for a W-2.');
  const p:Identity=r.value;
  if(selected&&(selected.ssn!==p.ssn||fullName(selected)!==fullName(p)||street(selected)!==street(p)||selected.city!==p.city||selected.zip!==p.zip))
   throw unavailable('Resolve conflicting employment identities before generating this W-2.');
  selected=p;
 }
 if(!selected)throw unavailable('A verified identity is required for the selected employee.');
 const p=selected;
 return {personKey,ssn:p.ssn,firstName:[p.firstName,p.middle[0]].filter(Boolean).join(' '),lastName:p.lastName,suffix:p.suffix,street:street(p),city:p.city,state:p.state,zip:p.zip};
}
