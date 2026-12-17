import {centsRatio,socialSecurityWageBase} from './payroll-tax-math.js';
import {safe} from './payroll-filing-math.js';
import {knownWageMinimum} from './payroll-ytd.js';

export type AnnualPayment={id:string;personKey:string;name:string;payDate:string;gross:number;federal:number;ss:number;medicare:number;additional:number;
 ohio:number;toledo:number;school:number;district:string;schoolBasis:string;futa:number;ohioUi:number;employerSs:number;employerMedicare:number;
 overtime:number;priorSs:number;priorMedicare:number;priorFuta:number;priorUi:number};
type WageBoxes={box1:number;box2:number;box3:number;box4:number;box5:number;box6:number;box16:number;box17:number;toledoWages:number;toledoTax:number};
const empty=():WageBoxes=>({box1:0,box2:0,box3:0,box4:0,box5:0,box6:0,box16:0,box17:0,toledoWages:0,toledoTax:0});
const add=(a:WageBoxes,b:WageBoxes)=>{for(const key of Object.keys(a) as (keyof WageBoxes)[])a[key]=safe(a[key]+b[key]);};
export function annualFigures(payments:AnnualPayment[],year:number,qualifiedOvertime:Record<string,number>){
 if(year!==2026&&year!==2027)throw Error('Unsupported annual year');
 const blockers:string[]=[];
 const people=new Map<string,{name:string;personKey:string;boxes:WageBoxes;districts:Record<string,{wages:number;tax:number}>;
 overtimeGross:number;qualifiedOvertimeCents:number|null;futaWages:number;ohioUiWages:number}>();
 const w3=empty(),quarters=Array.from({length:4},(_,i)=>({quarter:i+1,gross:0,futaWages:0,futaAccrued:0,ohioUiWages:0,ohioUiAccrued:0,ohioWithheld:0,toledoWithheld:0}));
 const matching=payments.filter(p=>p.payDate.startsWith(year+'-')).sort((a,b)=>a.payDate.localeCompare(b.payDate)||a.priorMedicare-b.priorMedicare||a.id.localeCompare(b.id));
 for(const p of matching){
  for(const key of ['gross','federal','ss','medicare','additional','ohio','toledo','school','futa','ohioUi','employerSs','employerMedicare','overtime','priorSs','priorMedicare','priorFuta','priorUi'] as const)safe(p[key]);
  let person=people.get(p.personKey);
  if(!person){person={name:p.name,personKey:p.personKey,boxes:empty(),districts:{},overtimeGross:0,qualifiedOvertimeCents:null,futaWages:0,ohioUiWages:0};people.set(p.personKey,person);}
  if(person.name!==p.name)blockers.push('Verify current legal name and identity for '+p.personKey+'; names changed across recorded payments.');
  const known=knownWageMinimum(person.boxes.box1,p.payDate);
  if(p.priorMedicare!==known.priorMedicareWagesCents||p.priorSs!==known.priorSocialSecurityWagesCents||p.priorFuta!==known.priorFutaWagesCents||p.priorUi!==known.priorOhioUiWagesCents)
   blockers.push('Year-to-date wage history does not reconcile for payment '+p.id+'.');
  const ssWages=Math.min(p.gross,Math.max(0,socialSecurityWageBase(p.payDate)-p.priorSs));
  const futaWages=Math.min(p.gross,Math.max(0,700000-p.priorFuta)),uiWages=Math.min(p.gross,Math.max(0,900000-p.priorUi));
  const additional=Math.min(p.gross,Math.max(0,p.priorMedicare+p.gross-20000000));
  if(p.ss!==centsRatio(ssWages,620)||p.employerSs!==p.ss||p.medicare!==centsRatio(p.gross,145)||p.employerMedicare!==p.medicare||p.additional!==centsRatio(additional,90))
   blockers.push('FICA wages or withholding do not reconcile for payment '+p.id+'.');
  const boxes={box1:p.gross,box2:p.federal,box3:ssWages,box4:p.ss,box5:p.gross,box6:safe(p.medicare+p.additional),box16:p.gross,box17:p.ohio,toledoWages:p.gross,toledoTax:p.toledo};
  add(person.boxes,boxes);add(w3,boxes);
  person.futaWages=safe(person.futaWages+futaWages);person.ohioUiWages=safe(person.ohioUiWages+uiWages);
  person.overtimeGross=safe(person.overtimeGross+p.overtime);
  if(p.schoolBasis!=='none'||p.school){
   if(!/^\d{4}$/.test(p.district))blockers.push('A valid Ohio school district must be reconciled for payment '+p.id+'.');
   else{const d=person.districts[p.district]??={wages:0,tax:0};d.wages=safe(d.wages+p.gross);d.tax=safe(d.tax+p.school);}
  }
  const q=quarters[Math.floor((Number(p.payDate.slice(5,7))-1)/3)]!;
  q.gross=safe(q.gross+p.gross);q.futaWages=safe(q.futaWages+futaWages);q.ohioUiWages=safe(q.ohioUiWages+uiWages);
  q.futaAccrued=safe(q.futaAccrued+p.futa);q.ohioUiAccrued=safe(q.ohioUiAccrued+p.ohioUi);
  q.ohioWithheld=safe(q.ohioWithheld+p.ohio);q.toledoWithheld=safe(q.toledoWithheld+p.toledo);
 }
 for(const p of people.values()){
  const reviewed=qualifiedOvertime[p.personKey];
  if(reviewed===undefined){if(p.overtimeGross)blockers.push('Verify qualified FLSA overtime premium (W-2 code TT) for '+p.personKey+'.');else p.qualifiedOvertimeCents=0;}
  else if(safe(reviewed)>p.overtimeGross)blockers.push('Qualified overtime exceeds recorded overtime wages for '+p.personKey+'.');
  else p.qualifiedOvertimeCents=reviewed;
 }
 for(const key of Object.keys(qualifiedOvertime))if(!people.has(key))blockers.push('Overtime review refers to an unknown or unpaid person.');
 const futaWages=quarters.reduce((n,q)=>safe(n+q.futaWages),0);
 return{people:[...people.values()],w3,quarters,blockers:[...new Set(blockers)],paymentCount:matching.length,
  futa:{totalPayments:w3.box1,excludedPayments:0,aboveWageBase:safe(w3.box1-futaWages),taxableWages:futaWages,
   taxAtFullCreditCents:centsRatio(futaWages,60),accruedCents:quarters.reduce((n,q)=>safe(n+q.futaAccrued),0)},
  qualifiedOvertimeTotalCents:[...people.values()].reduce((n,p)=>safe(n+(p.qualifiedOvertimeCents??0)),0)};
}
