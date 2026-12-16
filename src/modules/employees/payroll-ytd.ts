import {socialSecurityWageBase} from './payroll-tax-math.js';
// Recorded native-payroll sources use ordinary taxable gross for every wage base.
// These are minimum known amounts, never proof that external wages are absent.
export function knownWageMinimum(grossCents:number,payDate:string){
 if(!Number.isSafeInteger(grossCents)||grossCents<0)throw new Error('Invalid recorded year-to-date gross wages');
 return {
  priorSocialSecurityWagesCents:Math.min(grossCents,socialSecurityWageBase(payDate)),
  priorMedicareWagesCents:grossCents,
  priorFutaWagesCents:Math.min(grossCents,700_000),
  priorOhioUiWagesCents:Math.min(grossCents,900_000),
 };
}
export type KnownWageMinimum=ReturnType<typeof knownWageMinimum>;
export function belowKnownWages(opening:KnownWageMinimum,minimum:KnownWageMinimum){
 return (Object.keys(minimum) as Array<keyof KnownWageMinimum>).filter(key=>{
  const amount=opening[key];
  if(!Number.isSafeInteger(amount)||amount<0)throw new Error('Invalid prior wage opening');
  return amount<minimum[key];
 });
}
