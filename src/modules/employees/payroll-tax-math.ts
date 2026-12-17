// 2026 and gated 2027 internal tax-withholding REVIEW arithmetic.
// Primary references:
// IRS Publication 15-T (2026), Worksheet 1A and Automated Payroll tables:
// https://www.irs.gov/publications/p15t
// IRS Publication 15 (2026) Social Security and Medicare:
// https://www.irs.gov/publications/p15
// Ohio Optional Computer Formula, effective 2026-08-01:
// https://dam.assets.ohio.gov/image/upload/tax.ohio.gov/employer_withholding/2026%20Withholding%20Tables/WHT_OptionalComputerFormula_2026.pdf
// Toledo 2.5% qualifying wages: https://toledo.oh.gov/pay-taxes
// Returns tax estimates; never authorizes money movement or filing.
export const RULE_SET='2026-federal-ohio-aug-toledo-v2' as const;
export const SS_WAGE_BASE_CENTS=18_450_000;
export const RULE_SET_2027='2027-federal-ohio-aug2026-toledo-candidate-v1' as const;
export const RULE_SET_2027_RELEASE='2027-federal-ohio-aug2026-toledo-v1' as const;
export const SS_WAGE_BASE_2027_CENTS=19_230_000; // SSA 2027 contribution and benefit base determination.
export type TaxYear=2026|2027;
export function taxYearForPayDate(payDate:string):TaxYear {
 const date=new Date(payDate+'T12:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(payDate)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==payDate)throw new Error('Invalid actual payroll pay date');
 if(payDate>='2026-08-01'&&payDate<='2026-12-31')return 2026;
 if(payDate>='2027-01-01'&&payDate<='2027-12-31')return 2027;
 throw new Error('Supported actual pay dates are August 1, 2026–December 31, 2027');
}
export function socialSecurityWageBase(payDate:string){return taxYearForPayDate(payDate)===2027?SS_WAGE_BASE_2027_CENTS:SS_WAGE_BASE_CENTS;}
export const ADDITIONAL_MEDICARE_THRESHOLD_CENTS=20_000_000;
type FilingStatus='single'|'married_joint'|'head_of_household';
export type Election={
 federalStatus:FilingStatus;federalTwoJobs:boolean;
 federalExempt?:boolean;federalExemptionYear?:number;ohioExtraCents?:number;
 federalStep3CreditsCents:number;federalStep4aIncomeCents:number;
 federalStep4bDeductionsCents:number;federalStep4cExtraCents:number;
 ohioIt4Exemptions:number;
 schoolDistrictCode:string;schoolDistrictBasis:'none'|'earned_income'|'traditional';
 schoolDistrictRateBps:number;toledoWorkplaceConfirmed:boolean;
};
export type WageHistory={priorSocialSecurityWagesCents:number;priorMedicareWagesCents:number;
 priorFutaWagesCents?:number;priorOhioUiWagesCents?:number};
export type EmployerTaxSettings={
 ohioUiRateBps:number;futaEffectiveRateBps:number;verified:boolean;recordReference:string;
};
export type TaxInput={
 grossCents:number;voluntaryDeductionsCents:number;reimbursementCents:number;
 // Bonuses, commissions and retroactive payments may require Ohio's
 // supplemental withholding rate rather than regular wage tables.
 ohioSupplementalWagesCents?:number;
 payPeriods:number;payDate:string;
 employerTaxes?:EmployerTaxSettings;
 election:Election;history:WageHistory;
 reimbursementsVerifiedNonTaxable:boolean;
};
type Band={from:number;base:number;rate:number};
const bands:{[status in FilingStatus]:{normal:Band[];twoJobs:Band[]}}={
 married_joint:{
  normal:[[0,0,0],[19300,0,0.10],[44100,2480,0.12],[120100,11600,0.22],
    [230700,35932,0.24],[422850,82048,0.32],[531750,116896,0.35],
    [788000,206583.50,0.37]].map(([from,base,rate])=>({from:from!,base:base!,rate:rate!})),
  twoJobs:[[0,0,0],[16100,0,0.10],[28500,1240,0.12],[66500,5800,0.22],
    [121800,17966,0.24],[217875,41024,0.32],[272325,58448,0.35],
    [400450,103291.75,0.37]].map(([from,base,rate])=>({from:from!,base:base!,rate:rate!})),
 },
 single:{
  normal:[[0,0,0],[7500,0,0.10],[19900,1240,0.12],[57900,5800,0.22],
    [113200,17966,0.24],[209275,41024,0.32],[263725,58448,0.35],
    [648100,192979.25,0.37]].map(([from,base,rate])=>({from:from!,base:base!,rate:rate!})),
  twoJobs:[[0,0,0],[8050,0,0.10],[14250,620,0.12],[33250,2900,0.22],
    [60900,8983,0.24],[108938,20512,0.32],[136163,29224,0.35],
    [328350,96489.63,0.37]].map(([from,base,rate])=>({from:from!,base:base!,rate:rate!})),
 },
 head_of_household:{
  normal:[[0,0,0],[15550,0,0.10],[33250,1770,0.12],[83000,7740,0.22],
    [121250,16155,0.24],[217300,39207,0.32],[271750,56631,0.35],
    [656150,191171,0.37]].map(([from,base,rate])=>({from:from!,base:base!,rate:rate!})),
  twoJobs:[[0,0,0],[12075,0,0.10],[20925,885,0.12],[45800,3870,0.22],
    [64925,8077.50,0.24],[112950,19603.50,0.32],[140175,28315.50,0.35],
    [332375,95585.50,0.37]].map(([from,base,rate])=>({from:from!,base:base!,rate:rate!})),
 },
};
// IRS Publication 15-T (2027), Section 1, automated percentage tables (Worksheet 1A).
const bands2027:typeof bands={
 married_joint:{
  normal:[[0,0,0],[20300,0,0.1],[45900,2560,0.12],[124350,11974,0.22],[238550,37098,0.24],[436950,84714,0.32],[549400,120698,0.35],[813950,213290.5,0.37]].map(([from,base,rate])=>({from:from!,base:base!,rate:rate!})),
  twoJobs:[[0,0,0],[16600,0,0.1],[29400,1280,0.12],[68625,5987,0.22],[125725,18549,0.24],[224925,42357,0.32],[281150,60349,0.35],[413425,106645.25,0.37]].map(([from,base,rate])=>({from:from!,base:base!,rate:rate!})),
 },
 single:{
  normal:[[0,0,0],[8000,0,0.1],[20800,1280,0.12],[60025,5987,0.22],[117125,18549,0.24],[216325,42357,0.32],[272550,60349,0.35],[669375,199237.75,0.37]].map(([from,base,rate])=>({from:from!,base:base!,rate:rate!})),
  twoJobs:[[0,0,0],[8300,0,0.1],[14700,640,0.12],[34313,2993.5,0.22],[62863,9274.5,0.24],[112463,21178.5,0.32],[140575,30174.5,0.35],[338988,99618.88,0.37]].map(([from,base,rate])=>({from:from!,base:base!,rate:rate!})),
 },
 head_of_household:{
  normal:[[0,0,0],[16325,0,0.1],[34575,1825,0.12],[85975,7993,0.22],[125425,16672,0.24],[224625,40480,0.32],[280875,58480,0.35],[677675,197360,0.37]].map(([from,base,rate])=>({from:from!,base:base!,rate:rate!})),
  twoJobs:[[0,0,0],[12463,0,0.1],[21588,912.5,0.12],[47288,3996.5,0.22],[67013,8336,0.24],[116613,20240,0.32],[144738,29240,0.35],[343138,98680,0.37]].map(([from,base,rate])=>({from:from!,base:base!,rate:rate!})),
 },
};
export function centsRatio(cents:number,bps:number,denom=10000):number{
 if(!Number.isSafeInteger(cents)||cents<0||!Number.isSafeInteger(bps)||bps<0||
  !Number.isSafeInteger(denom)||denom<=0)throw new Error('Invalid tax arithmetic');
 const result=(BigInt(cents)*BigInt(bps)+BigInt(denom)/2n)/BigInt(denom);
 if(result>BigInt(Number.MAX_SAFE_INTEGER))throw new Error('Unsafe payroll tax amount');
 return Number(result);
}
function federalIncomeForYear(wageCents:number,periods:number,e:Election,year:TaxYear){
 if(![52,26].includes(periods))throw new Error('Unsupported pay frequency');
 if(e.federalExempt)return 0;
 const adjustment=(e.federalTwoJobs?0:e.federalStatus==='married_joint'?1_290_000:860_000);
 const annual=Math.max(0,wageCents*periods+e.federalStep4aIncomeCents-
   e.federalStep4bDeductionsCents-adjustment);
 const selected=(year===2027?bands2027:bands)[e.federalStatus]?.[e.federalTwoJobs?'twoJobs':'normal'];
 if(!selected)throw new Error('Invalid W-4 status');
 const b=[...selected].reverse().find(r=>annual>=r.from*100);
 if(!b)throw new Error('Invalid federal bracket');
 const baseCents=Math.round(b.base*100);
 const annualTax=baseCents+centsRatio(annual-b.from*100,Math.round(b.rate*10000));
 // Worksheet 1A: tentative per period less annual credits / pay periods;
 // then add the extra withholding amount for the current period.
 const netAnnual=Math.max(0,annualTax-e.federalStep3CreditsCents);
 const tentative=Number((BigInt(netAnnual)+BigInt(periods)/2n)/BigInt(periods));
 return tentative+e.federalStep4cExtraCents;
}
export function federalIncome2026(wageCents:number,periods:number,e:Election){return federalIncomeForYear(wageCents,periods,e,2026);}
export function federalIncome2027(wageCents:number,periods:number,e:Election){return federalIncomeForYear(wageCents,periods,e,2027);}
export function ohioIncomeAugust2026(wageCents:number,periods:number,exemptions:number){
 if(![26,52].includes(periods))throw new Error('Unsupported pay frequency');
 const annual=Math.max(0,wageCents*periods-exemptions*65000);
 let withholdingAnnual:number;
 if(annual<=2_605_000)withholdingAnnual=centsRatio(annual,160);
 else if(annual<=10_000_000)withholdingAnnual=41680+
  centsRatio(annual-2_605_000,299);
 else withholdingAnnual=262791+centsRatio(annual-10_000_000,340);
 return Math.floor((withholdingAnnual*2+periods)/(2*periods));
}
function assertValid(i:TaxInput,year:TaxYear){
 const values=[i.grossCents,i.voluntaryDeductionsCents,i.reimbursementCents,
  i.ohioSupplementalWagesCents??0,
  i.history.priorSocialSecurityWagesCents,i.history.priorMedicareWagesCents,
  i.election.federalStep3CreditsCents,i.election.federalStep4aIncomeCents,
  i.election.federalStep4bDeductionsCents,i.election.federalStep4cExtraCents,
  i.election.ohioExtraCents??0];
 if(values.some(x=>!Number.isSafeInteger(x)||x<0||x>5_000_000_000))
  throw new Error('Invalid taxable wages, prior wages or W-4 amounts');
 if((i.ohioSupplementalWagesCents??0)>0&&
   i.history.priorMedicareWagesCents+i.grossCents>=100_000_000)
  throw new Error('High annual compensation with supplemental wages requires separate federal review');
 if(i.grossCents<i.voluntaryDeductionsCents)
  throw new Error('Voluntary deductions cannot exceed wages');
 if((i.ohioSupplementalWagesCents??0)>i.grossCents)
  throw new Error('Ohio supplemental wages cannot exceed gross wages');
 if(i.reimbursementCents>0&&!i.reimbursementsVerifiedNonTaxable)
  throw new Error('Reimbursement tax status must be reviewed before calculating taxes');
 if(taxYearForPayDate(i.payDate)!==year||![26,52].includes(i.payPeriods))
  throw new Error('Unsupported payroll year or pay frequency');
 if(i.election.federalExempt && (i.election.federalExemptionYear!==year||
  i.election.federalTwoJobs||i.election.federalStep3CreditsCents||
  i.election.federalStep4aIncomeCents||i.election.federalStep4bDeductionsCents||
  i.election.federalStep4cExtraCents))
  throw new Error('Exempt W-4 requires a current-year signed claim and no conflicting steps 2–4');
 if(!i.election.toledoWorkplaceConfirmed)
  throw new Error('All wages in the register must be verified taxable Toledo work');
 if(!Number.isSafeInteger(i.election.ohioIt4Exemptions)||
  i.election.ohioIt4Exemptions<0||i.election.ohioIt4Exemptions>100)
  throw new Error('Invalid Ohio exemption count');
 if(i.election.schoolDistrictBasis==='earned_income'||i.election.schoolDistrictBasis==='traditional'){
  if(!/^\d{4}$/.test(i.election.schoolDistrictCode)||
    !Number.isInteger(i.election.schoolDistrictRateBps)||
    i.election.schoolDistrictRateBps<=0||i.election.schoolDistrictRateBps>500)
    throw new Error('Invalid or unverified school district configuration');
 }else if(i.election.schoolDistrictCode!=='none'||
   i.election.schoolDistrictRateBps!==0)
  throw new Error('Verify school district tax applicability before calculating');
}
function calculateForYear(i:TaxInput,year:TaxYear){
 assertValid(i,year);
 const {grossCents:g,election:e,history:h,payPeriods:p}=i;
 const fed=federalIncomeForYear(g,p,e,year);
 // Ohio Admin. Code 5703-7-10: supplemental compensation (e.g., bonuses)
 // is withheld at the maximum statutory 2026 income tax rate of 2.75%.
 // Only regular compensation goes through the 2026 computer formula.
 const supplemental=i.ohioSupplementalWagesCents??0;
 const ohio=ohioIncomeAugust2026(g-supplemental,p,e.ohioIt4Exemptions)+
  centsRatio(supplemental,275)+(e.ohioExtraCents??0);
 const toledo=centsRatio(g,250);
 // Ohio SDIT computer method: traditional districts allow $650/year per
 // IT-4 exemption; earned-income districts allow no exemption reduction.
 const schoolBase=e.schoolDistrictBasis==='traditional'?
  Math.max(0,g-e.ohioIt4Exemptions*(65000/p)):g;
 const school=e.schoolDistrictBasis!=='none'?centsRatio(schoolBase,e.schoolDistrictRateBps):0;
 const employer=calculateEmployerTaxes(g,h,i.employerTaxes);
 const ssWages=Math.min(g,Math.max(0,socialSecurityWageBase(i.payDate)-
  h.priorSocialSecurityWagesCents));
 const employeeSS=centsRatio(ssWages,620);
 const medicare=centsRatio(g,145);
 const addMedWages=Math.max(0,h.priorMedicareWagesCents+g-
  ADDITIONAL_MEDICARE_THRESHOLD_CENTS)-
  Math.max(0,h.priorMedicareWagesCents-ADDITIONAL_MEDICARE_THRESHOLD_CENTS);
 const additionalMedicare=centsRatio(addMedWages,90);
 const total=fed+ohio+toledo+school+employeeSS+medicare+additionalMedicare;
 const projectedNet=g-total-i.voluntaryDeductionsCents+i.reimbursementCents;
 if(projectedNet<0)throw new Error('Withholding exceeds available wages; manual review required');
 if(!Number.isSafeInteger(total)||!Number.isSafeInteger(projectedNet))
  throw new Error('Withholding arithmetic exceeds safe limits');
 return{
  grossCents:g,federalIncomeCents:fed,ohioIncomeCents:ohio,
  toledoIncomeCents:toledo,schoolIncomeCents:school,
  socialSecurityCents:employeeSS,medicareCents:medicare,
  additionalMedicareCents:additionalMedicare,totalWithholdingCents:total,
  voluntaryDeductionsCents:i.voluntaryDeductionsCents,
  reimbursementCents:i.reimbursementCents,
  ohioSupplementalWagesCents:i.ohioSupplementalWagesCents??0,
  projectedNetCents:projectedNet,
  employerSocialSecurityCents:employeeSS,employerMedicareCents:medicare,
  ruleVersion:year===2027?RULE_SET_2027:RULE_SET,canDisburse:false,
  ...employer,bankVerified:false,
 };
}

/** Preserve the old year-specific entry point and reject cross-year use. */
export function calculateTax2026(i:TaxInput){return calculateForYear(i,2026);}
export function calculateTax2027(i:TaxInput){return calculateForYear(i,2027);}
export function calculateTax(i:TaxInput){return calculateForYear(i,taxYearForPayDate(i.payDate));}

// FUTA credit eligibility is an employer fact, not inferred from Ohio residency.
// Ohio's assigned total rate must include the technology/customer-service fee.
export function calculateEmployerTaxes(gross:number,h:WageHistory,settings?:EmployerTaxSettings){
 if(!settings)return {employerFutaCents:0,employerOhioUiCents:0,
  otherEmployerTaxesStatus:'not_calculated' as const};
 if(!settings.verified||settings.recordReference.trim().length<12||
  !Number.isInteger(settings.ohioUiRateBps)||settings.ohioUiRateBps<0||settings.ohioUiRateBps>1500||
  !Number.isInteger(settings.futaEffectiveRateBps)||settings.futaEffectiveRateBps<60||settings.futaEffectiveRateBps>600)
  throw new Error('Verify assigned Ohio total UI rate and effective FUTA rate/credit evidence');
 for(const amount of [h.priorFutaWagesCents,h.priorOhioUiWagesCents])
  if(!Number.isSafeInteger(amount)||amount!<0||amount!>5_000_000_000)
   throw new Error('Verify prior FUTA and Ohio UI wages for this legal employer and pay year');
 return {
  employerFutaCents:centsRatio(Math.min(gross,Math.max(0,700000-h.priorFutaWagesCents!)),settings.futaEffectiveRateBps),
  employerOhioUiCents:centsRatio(Math.min(gross,Math.max(0,900000-h.priorOhioUiWagesCents!)),settings.ohioUiRateBps),
  otherEmployerTaxesStatus:'calculated_from_verified_rates' as const,
 };
}
