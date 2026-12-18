import {z} from 'zod';
import {todayLocal,unavailable} from './personnel-vault.js';

export function checked<S extends z.ZodType>(schema:S,v:unknown):z.output<S>{
 const result=schema.safeParse(v);
 if(!result.success){
  const issue=result.error.issues[0];
  const at=issue?.path.filter(k=>/^[a-z0-9]{1,32}$/i.test(String(k))).join(' ');
  throw unavailable('Check '+(at||'the required fields')+'. '+(issue?.code==='custom'?issue.message:'Use the requested format and complete all confirmations.'));
 }
 return result.data;
}
const text=(max:number,min=1)=>z.string().trim().min(min).max(max).regex(/^[\x20-\x7E]*$/);
const date=z.string().date();
const yes=z.literal(true);
const phone=z.string().trim().regex(/^[0-9+(). -]{7,24}$/);
const ssn=z.string().trim().regex(/^(?:\d{9}|\d{3}-\d{2}-\d{4})$/).transform(s=>s.replaceAll('-',''))
 .refine(s=>!/^(000|666|9\d\d)|^\d{3}00|0000$/.test(s),'Check the SSN. Use the pending option if it has not been assigned.');
export const identity=z.strictObject({
 firstName:text(35),middle:text(35,0).default(''),lastName:text(35),suffix:text(5,0).default(''),
 street:text(55),apt:text(10,0).default(''),city:text(35),state:z.literal('OH'),zip:z.string().regex(/^\d{5}(-\d{4})?$/),
 birth:date.refine(s=>s<todayLocal()&&s>='1900-01-01','Check the date of birth.'),
 pending:z.boolean(),ssn:ssn.or(z.literal('')),confirm:ssn.or(z.literal('')),
 emergencyName:text(80,0).default(''),relationship:text(50,0).default(''),emergencyPhone:phone.or(z.literal('')).default(''),
 confirmed:yes,
}).refine(v=>v.pending?!v.ssn&&!v.confirm:!!v.ssn&&v.ssn===v.confirm,{message:'Confirm the SSN twice or select pending and clear both entries.',path:['ssn']})
 .transform(({confirm,confirmed,...v})=>v);
export type Identity=z.output<typeof identity>;
export const fullName=(p:Identity)=>[p.firstName,p.middle,p.lastName,p.suffix].filter(Boolean).join(' ');
export const street=(p:Identity)=>[p.street,p.apt].filter(Boolean).join(' ');
const money=z.number().int().min(0).max(5000000000);
export const w4=z.strictObject({status:z.enum(['single','married_joint','head_of_household']),twoJobs:z.boolean(),child:money,other:money,credits:money,income:money,deductions:money,extra:money.max(50000000),exempt:z.boolean()})
.refine(x=>!x.exempt||!(x.twoJobs||x.child||x.other||x.credits||x.income||x.deductions||x.extra),'For exemption leave Steps 2 through 4 blank.');
export const it4=z.strictObject({district:text(55),code:z.string().regex(/^\d{4}$/),self:z.number().int().min(0).max(1),spouse:z.number().int().min(0).max(1),dependents:z.number().int().min(0).max(100),extra:money.max(50000000)})
 .refine(x=>x.self+x.spouse+x.dependents<=100,'Check the exemption total.');
export const i9=z.strictObject({offerAccepted:yes,unassisted:yes,otherNames:text(50,0),includeSSN:z.boolean(),
 status:z.enum(['citizen','national','resident','authorized']),idType:z.enum(['','alien','admission','passport']),number:text(30,0),country:text(50,0),until:date.or(z.literal(''))})
 .refine(v=>v.status==='resident'?v.idType==='alien'&&!v.until:v.status==='authorized'?!!v.idType:!v.idType&&!v.until,'Select the applicable identification type and authorization date.')
 .refine(v=>v.idType==='alien'?/^\d{7,9}$/.test(v.number):v.idType==='admission'?/^\d{9}[a-zA-Z0-9]\d$/.test(v.number):v.idType==='passport'?!!v.number:!v.number,'Check the identification number.')
 .refine(v=>v.idType==='passport'?!!v.country:!v.country,'Provide the country only for a passport.');
const document=z.strictObject({title:text(40),issuer:text(40),number:text(35),expires:date.or(z.literal('N/A'))});
export const review=z.strictObject({sectionId:z.string().uuid(),listA:z.array(document).max(3),listB:document.optional(),listC:document.optional(),
 examiner:text(45),title:text(30),address:text(90),examined:yes,notes:text(65,0),reverify:date.or(z.literal(''))})
 .refine(v=>v.listA.length>0?!v.listB&&!v.listC:!!v.listB&&!!v.listC,'Use either List A or both List B and List C.');
export const report=z.strictObject({ein:z.string().regex(/^\d{2}-?\d{7}$/).transform(v=>v.replace('-','')).refine(v=>!/^0+$/.test(v),'Check the EIN.'),
 address:text(44),city:text(11),state:z.string().regex(/^[A-Z]{2}$/),zip:z.string().regex(/^\d{5}$/),email:z.string().email().max(22).or(z.literal('')),confirmed:yes});
export const setup=z.strictObject({classification:z.enum(['full_time','part_time','seasonal','temporary']),hourlyNonexempt:yes,shortHire:z.boolean(),
 everify:z.boolean(),offerAccepted:yes,handbook:text(250,0),safety:text(250,0),equipment:text(250,0),leave:text(250,0),bwc:text(100,0)});
export const payment=z.discriminatedUnion('method',[
 z.strictObject({method:z.literal('check')}),
 z.strictObject({method:z.literal('deposit'),bank:text(75),type:z.enum(['checking','savings']),routing:z.string().regex(/^\d{9}$/)
 .refine(r=>!/^0+$/.test(r)&&[...r].reduce((a,d,i)=>a+Number(d)*[3,7,1][i%3]!,0)%10===0,'Check the routing number.'),
 account:z.string().regex(/^\d{4,17}$/),confirm:z.string(),owner:yes})
]).refine(v=>v.method==='check'||v.account===v.confirm,'Account numbers must match.')
 .transform(v=>{if(v.method==='check')return v;const {confirm,...d}=v;return d;});
export const applyTax=z.strictObject({effectiveOn:date,verifiedSchoolDistrict:yes,toledoWorkplaceConfirmed:yes,reviewed:yes,
 code:z.string().regex(/^\d{4}$/),basis:z.enum(['none','traditional','earned_income']),rate:z.number().int().min(0).max(500),
 federal:z.enum(['signed','missing']),ohio:z.enum(['signed','missing']),w4Id:z.string().uuid().nullable(),it4Id:z.string().uuid().nullable()});
export const certs={
 w4:'Under penalties of perjury, I declare that this certificate, to the best of my knowledge and belief, is true, correct, and complete.',
 it4:'Under penalties of perjury, I declare that, to the best of my knowledge and belief, the information is true, correct and complete.',
 i9:'I am aware that federal law provides for imprisonment and/or fines for false statements, or the use of false documents, in connection with the completion of this form. I attest, under penalty of perjury, that this information, including my selection of the box attesting to my citizenship or immigration status, is true and correct.',
 review:'I attest, under penalty of perjury, that (1) I have examined the documentation presented by the above-named employee, (2) the above-listed documentation appears to be genuine and to relate to the employee named, and (3) to the best of my knowledge, the employee is authorized to work in the United States.',
 payment:'I request the selected pay method. If direct deposit is selected, I authorize my employer to credit wages to the account provided following verification. This replaces my previous request. I may revoke this request by electing a check.',
 ack:'I acknowledge receipt and review of the listed materials and instructions, including the equipment listed as issued.',
};
