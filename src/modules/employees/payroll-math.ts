// Monetary arithmetic uses integer cents and seconds, without floating-point dollar math.
// Ordinary hourly and reviewed shift-level compensation. Cross-workweek segments must be independently allocable.
// Other regular-rate compensation still requires independent review.
export type ShiftCompensation={mode:'hourly'|'piece_only'|'hourly_plus_piece';quantity:number;pieceRateCents:number;bonusCents:number};
export type PayInput = {
  id:string;
  employeeId:string;
  clockInAt:Date;
  workedSeconds:number;
  hourlyCents:number;
  multiplierBps:number;
  rateId:string;
  // Same-person hours across the legal entity for workweek accumulation.
  personKey:string;
  businessUnitId:string;
  compensation?:ShiftCompensation;
  minimumHourlyCents?:number;
};
export type PayCalculated=PayInput&{
  regularSeconds:number;overtimeSeconds:number;regularCents:number;overtimeCents:number;grossCents:number;
  pieceCents:number;bonusCents:number;straightCents:number;premiumCents:number;
};
export const WEEK_THRESHOLD_SECONDS=40*3600;
export const OVERTIME_WEEK_TIMEZONE='America/Detroit';
export function localWeekKey(date:Date){
  const parts=new Intl.DateTimeFormat('en-US',{
    timeZone:OVERTIME_WEEK_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit',
  }).formatToParts(date);
  const get=(type:string)=>parts.find(p=>p.type===type)?.value??'';
  const day=new Date(`${get('year')}-${get('month')}-${get('day')}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate()-(day.getUTCDay()+6)%7);
  return day.toISOString().slice(0,10);
}
export function roundRatio(amount:bigint,denominator:bigint){
  if(amount<0n||denominator<=0n)throw new Error('Invalid money input');
  const rounded=(amount+denominator/2n)/denominator;
  if(rounded>BigInt(Number.MAX_SAFE_INTEGER))throw new Error('Unsafe payroll amount');
  return Number(rounded);
}
export function payrollLineCents(seconds:number,rateCents:number,multiplierBps=10000){
  if(!Number.isSafeInteger(seconds)||seconds<0||!Number.isSafeInteger(rateCents)||rateCents<0||
    !Number.isSafeInteger(multiplierBps)||multiplierBps<10000)
    throw new Error('Invalid pay data');
  return roundRatio(BigInt(seconds)*BigInt(rateCents)*BigInt(multiplierBps),3600n*10000n);
}
// The end is exclusive. A clock-out exactly at the boundary belongs to the prior week.
export function crossesLocalWorkweek(start:Date,end:Date){
  if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)
    throw new Error('Invalid shift interval');
  return localWeekKey(start)!==localWeekKey(new Date(end.getTime()-1));
}
export function splitLocalWorkweeks(start:Date,end:Date,unpaidSeconds:number){
  if(!Number.isSafeInteger(unpaidSeconds)||unpaidSeconds<0)throw new Error('Invalid break duration');
  const crosses=crossesLocalWorkweek(start,end);
  const total=Math.round((end.getTime()-start.getTime())/1000)-unpaidSeconds;
  if(total<=0)throw new Error('Invalid worked time');
  if(!crosses)return [{start,end,workedSeconds:total}];
  if(unpaidSeconds)throw new Error('Cross-week unpaid break allocation requires review');
  const result:{start:Date;end:Date;workedSeconds:number}[]=[];
  const origin=start.getTime(),finish=end.getTime();
  let cursor=origin;
  while(cursor<finish){
    const key=localWeekKey(new Date(cursor));
    let lo=cursor,hi=finish;
    if(localWeekKey(new Date(finish-1))===key)lo=finish;
    else{
      while(hi-lo>1){
        const mid=lo+Math.floor((hi-lo)/2);
        if(localWeekKey(new Date(mid))===key)lo=mid;else hi=mid;
      }
      lo=hi;
    }
    const seconds=Math.round((lo-origin)/1000)-Math.round((cursor-origin)/1000);
    if(seconds>0)result.push({start:new Date(cursor),end:new Date(lo),workedSeconds:seconds});
    cursor=lo;
  }
  return result;
}
export function shiftCompensationAmounts(entry:PayInput){
  const c=entry.compensation;
  if(c&&(!['hourly','piece_only','hourly_plus_piece'].includes(c.mode)||
    ![c.quantity,c.pieceRateCents,c.bonusCents].every(n=>Number.isSafeInteger(n)&&n>=0)||
    (c.mode==='hourly'&&(c.quantity!==0||c.pieceRateCents!==0))||
    (c.mode!=='hourly'&&c.pieceRateCents<=0)))throw new Error('Invalid shift compensation');
  const pieceCents=c?c.quantity*c.pieceRateCents:0,bonusCents=c?.bonusCents??0;
  const hourly=c?.mode!=='piece_only';
  const straightCents=(hourly?payrollLineCents(entry.workedSeconds,entry.hourlyCents):0)+pieceCents+bonusCents;
  if(!Number.isSafeInteger(pieceCents)||!Number.isSafeInteger(straightCents))throw new Error('Unsafe shift compensation');
  return {pieceCents,bonusCents,straightCents,hourly,
    rateSeconds:(hourly?BigInt(entry.workedSeconds)*BigInt(entry.hourlyCents):0n)+3600n*BigInt(pieceCents+bonusCents)};
}
export function calculateGrossLines<T extends PayInput>(allEntries:T[]):(T&PayCalculated)[]{
  const ordered=[...allEntries].sort((a,b)=>a.clockInAt.getTime()-b.clockInAt.getTime()||
    a.id.localeCompare(b.id));
  type Week={seconds:number;straightRateSeconds:bigint;straightCents:number;floor:number;used:number;premiumPaid:number;overtimeUsed:number};
  const weeks=new Map<string,Week>();
  const keyOf=(entry:PayInput)=>entry.personKey+'|'+localWeekKey(entry.clockInAt);
  for(const entry of ordered){
    if(!Number.isSafeInteger(entry.workedSeconds)||entry.workedSeconds<=0||
       !Number.isSafeInteger(entry.hourlyCents)||entry.hourlyCents<=0||
       !Number.isSafeInteger(entry.multiplierBps)||entry.multiplierBps<10000)
      throw new Error('Invalid approved hourly pay data');
    const key=keyOf(entry);
    const w=weeks.get(key)??{seconds:0,straightRateSeconds:0n,straightCents:0,floor:0,used:0,premiumPaid:0,overtimeUsed:0};
    w.seconds+=entry.workedSeconds;
    if(!Number.isSafeInteger(w.seconds))throw new Error('Unsafe weekly hours');
    const amounts=shiftCompensationAmounts(entry),floor=entry.minimumHourlyCents??0;
    if(!Number.isSafeInteger(floor)||floor<0)throw new Error('Invalid wage floor');
    w.floor=Math.max(w.floor,floor);w.straightRateSeconds+=amounts.rateSeconds;w.straightCents+=amounts.straightCents;
    if(!Number.isSafeInteger(w.straightCents))throw new Error('Unsafe weekly wages');
    weeks.set(key,w);
  }
  for(const w of weeks.values()){
    const required=(BigInt(w.floor)*BigInt(w.seconds)+3599n)/3600n;
    if(BigInt(w.straightCents)<required||w.straightRateSeconds< BigInt(w.floor)*BigInt(w.seconds))
      throw new Error('Minimum wage shortfall; record reviewed make-up wages');
  }
  return ordered.map(entry=>{
    const w=weeks.get(keyOf(entry))!;
    const regularSeconds=Math.max(0,Math.min(entry.workedSeconds,WEEK_THRESHOLD_SECONDS-w.used));
    const overtimeSeconds=entry.workedSeconds-regularSeconds;
    w.used+=entry.workedSeconds;
    const amounts=shiftCompensationAmounts(entry),extras=amounts.pieceCents+amounts.bonusCents;
    const extraRegular=roundRatio(BigInt(extras)*BigInt(regularSeconds),BigInt(entry.workedSeconds));
    const regularCents=(amounts.hourly?payrollLineCents(regularSeconds,entry.hourlyCents):0)+extraRegular;
    // All straight-time hours are paid at the actual task rate. The additional
    // statutory half-time premium uses the weighted weekly regular rate.
    // Allocate rounded cumulative premiums so splitting shifts cannot erode it.
    w.overtimeUsed+=overtimeSeconds;
    const cumulative=roundRatio(BigInt(w.overtimeUsed)*w.straightRateSeconds,7200n*BigInt(w.seconds));
    const statutoryPremium=cumulative-w.premiumPaid;
    w.premiumPaid=cumulative;
    // Preserve higher explicitly configured multipliers; never use a configured
    // lower multiplier to reduce the ordinary nonexempt statutory floor.
    const contractualPremium=amounts.hourly&&entry.multiplierBps>15000
      ?roundRatio(BigInt(overtimeSeconds)*BigInt(entry.hourlyCents)*BigInt(entry.multiplierBps-10000),3600n*10000n):0;
    const premiumCents=Math.max(statutoryPremium,contractualPremium);
    const overtimeCents=(amounts.hourly?payrollLineCents(overtimeSeconds,entry.hourlyCents):0)+extras-extraRegular+premiumCents;
    const grossCents=regularCents+overtimeCents;
    if(!Number.isSafeInteger(grossCents))throw new Error('Unsafe gross pay');
    return{...entry,regularSeconds,overtimeSeconds,regularCents,overtimeCents,grossCents,pieceCents:amounts.pieceCents,bonusCents:amounts.bonusCents,straightCents:grossCents-premiumCents,premiumCents};
  });
}
