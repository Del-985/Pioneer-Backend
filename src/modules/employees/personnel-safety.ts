export function noSsn(value:string){
 // Standalone nine digits or common SSN separators. Exclude longer numbers, UUIDs and dates.
 return !/(?:^|[^\d])\d{3}[-. \u2010-\u2015]?\d{2}[-. \u2010-\u2015]?\d{4}(?!\d)/u.test(value);
}
export const ssnNotice='Do not put Social Security numbers in notes or references. Use protected onboarding.';
