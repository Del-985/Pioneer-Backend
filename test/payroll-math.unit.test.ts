import assert from 'node:assert/strict';
import test from 'node:test';
import {calculateGrossLines,payrollLineCents,localWeekKey,crossesLocalWorkweek,splitLocalWorkweeks} from '../src/modules/employees/payroll-math.js';

test('integer-cent gross payroll rounds and splits overtime after 40 clock-in-week hours',()=>{
  const person='person-A';
  const mk=(id:string,start:string,seconds:number)=>({
    id,employeeId:'staff-A',businessUnitId:'unit-1',personKey:person,
    clockInAt:new Date(start),workedSeconds:seconds,hourlyCents:2000,
    multiplierBps:15000,rateId:'rate-one',
  });
  const entries=calculateGrossLines([
    mk('b','2026-03-03T15:00:00Z',25*3600),
    mk('a','2026-03-02T15:00:00Z',20*3600),
  ]);
  assert.deepEqual(entries.map(x=>[x.id,x.regularSeconds,x.overtimeSeconds,x.grossCents]),[
    ['a',20*3600,0,40000],
    ['b',20*3600,5*3600,55000],
  ]);
  assert.equal(entries.reduce((total,x)=>total+x.grossCents,0),95000);
  assert.equal(payrollLineCents(1800,1999),1000);
  assert.equal(payrollLineCents(3600,2000,15000),3000);
});
test('payroll carries different shifts in a new workweek to a fresh threshold',()=>{
  const rows=calculateGrossLines([
    {id:'one',employeeId:'a',businessUnitId:'u',personKey:'person',
      rateId:'r',clockInAt:new Date('2026-03-07T13:00:00Z'),workedSeconds:42*3600,
      hourlyCents:1800,multiplierBps:15000},
    {id:'two',employeeId:'a',businessUnitId:'u',personKey:'person',
      rateId:'r',clockInAt:new Date('2026-03-09T13:00:00Z'),workedSeconds:8*3600,
      hourlyCents:1800,multiplierBps:15000},
  ]);
  assert.equal(rows[0]?.overtimeSeconds,7200);
  assert.equal(rows[1]?.overtimeSeconds,0);
  assert.equal(localWeekKey(new Date('2026-03-08T06:59:00Z')),'2026-03-02');
  assert.equal(localWeekKey(new Date('2026-03-09T06:00:00Z')),'2026-03-09');
});

test('mixed-rate overtime uses weighted regular rate across business units',()=>{
  const mk=(id:string,day:number,hours:number,rate:number,unit:string,multiplierBps=15000)=>({
    id,employeeId:id,businessUnitId:unit,personKey:'same-person',
    clockInAt:new Date(Date.UTC(2026,11,7+day,14)),workedSeconds:hours*3600,
    hourlyCents:rate,rateId:id,multiplierBps,
  });
  const rows=calculateGrossLines([mk('high',0,30,2000,'u1'),mk('low',1,20,1000,'u2')]);
  assert.equal(rows[0]?.grossCents,60000);
  assert.equal(rows[1]?.regularCents,10000);
  assert.equal(rows[1]?.overtimeSeconds,36000);
  assert.equal(rows[1]?.overtimeCents,18000); // $100 straight + $80 premium
  assert.equal(rows.reduce((sum,r)=>sum+r.grossCents,0),88000);
  const lowMultiplier=calculateGrossLines([mk('high',0,30,2000,'u1'),mk('low',1,20,1000,'u2',10000)]);
  assert.equal(lowMultiplier[1]?.overtimeCents,18000);
  const higher=calculateGrossLines([mk('high',0,30,2000,'u1'),mk('low',1,20,1000,'u2',20000)]);
  assert.equal(higher[1]?.overtimeCents,20000);
});
test('cross-week detection includes carry-in shifts and excludes exact clock-out boundary',()=>{
  const start=new Date('2026-12-07T04:00:00Z');
  assert.equal(crossesLocalWorkweek(start,new Date('2026-12-07T05:00:00Z')),false);
  assert.equal(crossesLocalWorkweek(start,new Date('2026-12-07T05:00:01Z')),true);
  assert.equal(crossesLocalWorkweek(new Date('2026-12-07T05:00:00Z'),new Date('2026-12-07T10:00:00Z')),false);
  assert.throws(()=>crossesLocalWorkweek(start,start));
});

test('overnight segments conserve time and reject ambiguous breaks',()=>{
 const start=new Date('2026-12-07T03:00:00Z'),end=new Date('2026-12-07T09:00:00Z');
 const segments=splitLocalWorkweeks(start,end,0);
 assert.deepEqual(segments.map(s=>s.workedSeconds),[7200,14400]);
 assert.equal(segments[0]?.end.toISOString(),'2026-12-07T05:00:00.000Z');
 assert.throws(()=>splitLocalWorkweeks(start,end,900),/break allocation/);
 assert.equal(splitLocalWorkweeks(start,new Date('2026-12-07T05:00:00Z'),900)[0]?.workedSeconds,6300);
});

test('piece earnings and shift bonuses enter the weekly regular rate',()=>{
 const base={id:'p',employeeId:'e',personKey:'e',businessUnitId:'u',rateId:'r',clockInAt:new Date('2026-12-07T13:00:00Z'),workedSeconds:45*3600,hourlyCents:1500,multiplierBps:15000,minimumHourlyCents:1100};
 const row=calculateGrossLines([{...base,compensation:{mode:'piece_only',quantity:60,pieceRateCents:1500,bonusCents:9000}}])[0]!;
 assert.equal(row.pieceCents,90000);assert.equal(row.bonusCents,9000);assert.equal(row.premiumCents,5500);assert.equal(row.grossCents,104500);
 const hybrid=calculateGrossLines([{...base,compensation:{mode:'hourly_plus_piece',quantity:10,pieceRateCents:1000,bonusCents:3500}}])[0]!;
 assert.equal(hybrid.straightCents,81000);assert.equal(hybrid.premiumCents,4500);
 assert.throws(()=>calculateGrossLines([{...base,compensation:{mode:'piece_only',quantity:10,pieceRateCents:1500,bonusCents:0}}]),/Minimum wage shortfall/);
});
