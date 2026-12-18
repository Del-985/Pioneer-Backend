import {z} from 'zod';
const ascii=(max:number,min=1)=>z.string().trim().min(min).max(max).regex(/^[\x20-\x7e]*$/,'Use printable characters supported by the official form');
const ein=z.string().trim().regex(/^\d{2}-?\d{7}$/).transform(v=>v.replace('-','')).refine(v=>!/^0+$/.test(v),'Enter an assigned EIN');
const ssn=z.string().trim().regex(/^\d{3}-?\d{2}-?\d{4}$/).transform(v=>v.replaceAll('-','')).refine(v=>!(/^(000|666|9\d\d)/.test(v)||v.slice(3,5)==='00'||v.slice(5)==='0000'),'Enter a valid assigned SSN');
const address={street:ascii(55),city:ascii(35),state:z.literal('OH'),zip:z.string().regex(/^\d{5}(?:-\d{4})?$/)};
const employer=z.object({ein,...address,ohioAccount:ascii(20,0),signerName:ascii(35),signerTitle:ascii(35),phone:z.string().trim().regex(/^[0-9()+ .-]{10,20}$/)}).strict();
const common={employer,verifiedIdentityAndAmounts:z.literal(true),ordinaryOriginalReturn:z.literal(true)};
const form940=z.object({...common,kind:z.literal('form-940'),form940Required:z.literal(true),fullCreditAndDepositsVerified:z.literal(true),
 priorCreditCents:z.number().int().min(0).max(5000000000),overpaymentChoice:z.enum(['carry_forward','refund_check']),noExemptPaymentsOrAdjustments:z.literal(true)}).strict();
const w2=z.object({...common,kind:z.literal('form-w2'),copy:z.enum(['employee','employer_local']),
 employee:z.object({personKey:z.string().uuid(),ssn,firstName:ascii(35),lastName:ascii(35),suffix:ascii(5,0),...address}).strict(),
 allBoxTreatmentVerified:z.literal(true)}).strict();
const w3=z.object({...common,kind:z.literal('form-w3'),payerKind:z.enum(['941','944']),contactName:ascii(35),contactEmail:z.string().trim().email().max(65).regex(/^[\x20-\x7e]+$/),allBoxTreatmentVerified:z.literal(true),informationalCopyAcknowledged:z.literal(true)}).strict();
const toledo=z.object({...common,kind:z.literal('toledo-w3'),toledoAccount:ascii(20),monthlyRemittancesVerified:z.literal(true),
 ordinaryToledoWorkplaceNoRemoteOrExtraResidentTax:z.literal(true),accountRemainsActive:z.literal(true)}).strict();
export const officialAnnualFormSchema=z.discriminatedUnion('kind',[form940,w2,w3,toledo]);
export type OfficialAnnualForm=z.infer<typeof officialAnnualFormSchema>;
export type FormEmployer=OfficialAnnualForm['employer'];
