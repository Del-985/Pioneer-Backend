import {centsRatio} from './payroll-tax-math.js';
import {safe} from './payroll-filing-math.js';
import type {annualFigures} from './payroll-annual-math.js';
export type Figures=ReturnType<typeof annualFigures>;
export type AnnualPerson=Figures['people'][number];
export type ExternalTaxRecord={id:string;kind:string;authority:string;form_name:string;period_start:string;period_end:string;completed_on:string;amount_cents:string|null};
const sum=(values:number[])=>values.reduce((a,b)=>safe(a+safe(b)),0);
const money=(n:unknown)=>{if(n===null||n===undefined||n==='')throw Error('Tax remittance amount is missing.');return safe(Number(n));};
export function w2LocalRows(person:AnnualPerson){
 const rows=[{locality:'TOLEDO',wages:person.boxes.toledoWages,tax:person.boxes.toledoTax},...Object.entries(person.districts).filter(([,d])=>d.wages||d.tax).sort(([a],[b])=>a.localeCompare(b)).map(([code,d])=>{
 if(!/^\d{4}$/.test(code))throw Error('Invalid school district.');return{locality:'SD '+code,wages:d.wages,tax:d.tax};})];
 if(rows.length>2)throw Error('More than two local wage rows need separately prepared additional W-2 copies. No rows were omitted.');
 return rows;
}
export function w3FormFigures(figures:Figures){
 const local=figures.people.flatMap(w2LocalRows);
 return{...figures.w3,count:figures.people.length,localWages:sum(local.map(r=>r.wages)),localTax:sum(local.map(r=>r.tax))};
}
export function form940Figures(figures:Figures,records:ExternalTaxRecord[],year:number,priorCredit:number){
 const f=figures.futa;
 if(f.excludedPayments!==0||f.totalPayments!==safe(f.aboveWageBase+f.taxableWages)||f.taxAtFullCreditCents!==centsRatio(f.taxableWages,60))throw Error('FUTA wage totals do not reconcile for the supported full-credit return.');
 if(Math.abs(f.accruedCents-f.taxAtFullCreditCents)>figures.paymentCount)throw Error('Recorded FUTA accruals differ from the full-credit calculation. Reconcile employer liabilities before generating Form 940.');
 const related=records.filter(r=>r.kind==='remittance'&&r.authority==='irs'&&/^(form\s+)?940(?:\s|$)/i.test(r.form_name));
 if(related.some(r=>r.period_start<year+'-01-01'||r.period_end>year+'-12-31'))throw Error('A Form 940 remittance covers more than this tax year; resolve its allocation.');
 const deposits=safe(sum(related.map(r=>money(r.amount_cents)))+safe(priorCredit));
 let cumulative=0,previous=0;
 const quarters=figures.quarters.map(q=>{cumulative=safe(cumulative+q.futaWages);const current=centsRatio(cumulative,60),amount=current-previous;previous=current;return amount;});
 if(quarters.length!==4||previous!==f.taxAtFullCreditCents)throw Error('Quarterly FUTA liabilities do not reconcile.');
 return{line3:f.totalPayments,line4:0,line5:f.aboveWageBase,line6:f.aboveWageBase,line7:f.taxableWages,line8:f.taxAtFullCreditCents,line12:f.taxAtFullCreditCents,line13:deposits,line14:Math.max(0,f.taxAtFullCreditCents-deposits),line15:Math.max(0,deposits-f.taxAtFullCreditCents),quarters};
}
export function toledoFormFigures(figures:Figures,records:ExternalTaxRecord[],year:number){
 const monthly=Array<number>(12).fill(0);
 for(const r of records.filter(r=>r.kind==='remittance'&&r.authority==='toledo')){
  if(r.period_start.slice(0,4)!==String(year)||r.period_start.slice(0,7)!==r.period_end.slice(0,7))throw Error('Allocate Toledo remittances to their individual withholding months before generating this reconciliation.');
  const i=Number(r.period_start.slice(5,7))-1;if(i<0||i>11)throw Error('Invalid Toledo withholding period.');
  monthly[i]=safe(monthly[i]!+money(r.amount_cents));
 }
 const remitted=sum(monthly),withheld=figures.w3.toledoTax;
 return{w2Count:figures.people.length,wages:figures.w3.toledoWages,withheld,monthly,remitted,balance:withheld-remitted};
}
