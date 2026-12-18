import {noSsn,ssnNotice} from './personnel-safety.js';
import {pool} from '../../db/pool.js';
import {z} from 'zod';
import {HttpError} from '../../lib/http-error.js';
import {assertBusinessUnitPermission} from '../access/authorization.service.js';
import {crossesLocalWorkweek,localWeekKey} from './payroll-math.js';
export const shiftCompensationSchema=z.object({
 timeEntryId:z.string().uuid(),mode:z.enum(['hourly','piece_only','hourly_plus_piece']),
 quantity:z.number().int().min(0).max(100000),pieceRateCents:z.number().int().min(0).max(1000000),
 bonusCents:z.number().int().min(0).max(50000000),evidence:z.string().trim().min(12).max(1000).refine(noSsn,ssnNotice),
}).strict().refine(x=>x.mode==='hourly'?x.quantity===0&&x.pieceRateCents===0:x.pieceRateCents>0)
 .refine(x=>x.quantity*x.pieceRateCents<=50000000);
export async function listShiftCompensation(user:string,unit:string){
 await assertBusinessUnitPermission(user,unit,'payroll.read');
 const q=await pool.query(`SELECT c.*,e.employee_id FROM payroll_shift_compensation c JOIN employee_time_entries e ON e.id=c.time_entry_id
 WHERE c.business_unit_id=$1 ORDER BY c.reviewed_at DESC LIMIT 500`,[unit]);
 return {data:q.rows};
}
export async function setShiftCompensation(user:string,unit:string,input:z.infer<typeof shiftCompensationSchema>){
 await assertBusinessUnitPermission(user,unit,'payroll.manage');
 input=shiftCompensationSchema.parse(input);
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const q=await c.query(`SELECT t.*,b.legal_entity_id FROM employee_time_entries t JOIN business_units b ON b.id=t.business_unit_id
   WHERE t.id=$1 AND t.business_unit_id=$2 FOR UPDATE OF t`,[input.timeEntryId,unit]);
  const e=q.rows[0];
  if(!e||e.review_status!=='approved'||!e.clock_out_at)throw new HttpError(409,'COMPENSATION_TIME_UNAPPROVED','Select a closed approved shift in this business.');
  if(crossesLocalWorkweek(e.clock_in_at,e.clock_out_at))throw new HttpError(409,'COMPENSATION_WEEK_SPLIT_REQUIRED','Allocate earnings to reviewed single-week shifts first.');
  const week=localWeekKey(e.clock_in_at);
  const existing=await c.query(`SELECT 1 FROM payroll_runs WHERE legal_entity_id=$1 AND status<>'void'
   AND period_start<=$2::date AND period_end>$2::date LIMIT 1`,[e.legal_entity_id,week]);
  if(existing.rows.length)throw new HttpError(409,'COMPENSATION_PAYROLL_LOCKED','Existing employer payroll covers this week. Void affected drafts or use a reviewed correction.');
  const a=await c.query(`INSERT INTO payroll_shift_compensation(time_entry_id,business_unit_id,mode,quantity,piece_rate_cents,bonus_cents,
   source_start_at,source_end_at,source_unpaid_seconds,evidence,reviewed_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
   ON CONFLICT(time_entry_id) DO UPDATE SET mode=excluded.mode,quantity=excluded.quantity,piece_rate_cents=excluded.piece_rate_cents,
   bonus_cents=excluded.bonus_cents,source_start_at=excluded.source_start_at,source_end_at=excluded.source_end_at,
   source_unpaid_seconds=excluded.source_unpaid_seconds,evidence=excluded.evidence,reviewed_by_user_id=excluded.reviewed_by_user_id,reviewed_at=now() RETURNING *`,
   [input.timeEntryId,unit,input.mode,input.quantity,input.pieceRateCents,input.bonusCents,e.clock_in_at,e.clock_out_at,e.unpaid_break_seconds,input.evidence,user]);
  await c.query(`INSERT INTO audit_log(actor_user_id,business_unit_id,action,resource_type,resource_id,metadata)
   VALUES($1,$2,'payroll.compensation.reviewed','employee_time_entry',$3,$4::jsonb)`,[user,unit,input.timeEntryId,JSON.stringify(input)]);
  await c.query('COMMIT');return {data:a.rows[0]};
 }catch(err){await c.query('ROLLBACK');throw err;}finally{c.release();}
}
