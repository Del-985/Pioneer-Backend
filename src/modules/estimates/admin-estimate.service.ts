import { nextDocumentNumber } from '../../lib/document-number.js';
import type { PoolClient } from 'pg';
import type { z } from 'zod';
import { pool } from '../../db/pool.js';
import { HttpError } from '../../lib/http-error.js';
import { paginationMeta } from '../../lib/pagination.js';
import { assertBusinessUnitPermission } from '../access/authorization.service.js';
import { writeAuditEvent } from '../audit/admin-audit.service.js';
import { createEstimateSchema, estimateListQuerySchema, updateEstimateSchema, scheduleEstimateSchema } from './admin-estimate.schemas.js';

type ListQuery=z.infer<typeof estimateListQuerySchema>;
type CreateInput=z.infer<typeof createEstimateSchema>;
type UpdateInput=z.infer<typeof updateEstimateSchema>;
type ScheduleInput=z.infer<typeof scheduleEstimateSchema>;
type LineInput=CreateInput['lines'][number];

type EstimateRow={id:string;customer_id:string;customer_name?:string;estimate_number:string;status:string;currency:string;subtotal_cents:string;tax_cents:string;total_cents:string;valid_until:string|null;notes:string|null;created_at:Date;updated_at:Date;effective_status?:string;work_order_id?:string|null;work_order_number?:string|null;work_order_status?:string|null;schedule_entry_id?:string|null;starts_at?:Date|null;ends_at?:Date|null};
type LineRow={id:string;position:number;description:string;quantity:string;unit_price_cents:string;line_total_cents:string};

function calculateLines(lines:LineInput[]){
  const calculated=lines.map((line,index)=>{
    const total=Math.round(line.quantity*line.unitPriceCents);
    if(!Number.isSafeInteger(total)) throw new HttpError(400,'AMOUNT_TOO_LARGE','An estimate line exceeds supported numeric precision.');
    return {...line,position:index,lineTotalCents:total};
  });
  const subtotal=calculated.reduce((sum,line)=>sum+line.lineTotalCents,0);
  if(!Number.isSafeInteger(subtotal)) throw new HttpError(400,'AMOUNT_TOO_LARGE','Estimate total exceeds supported numeric precision.');
  return {calculated,subtotal};
}

async function validateCustomer(client:PoolClient,businessUnitId:string,customerId:string){
  const result=await client.query('SELECT 1 FROM customers WHERE id=$1 AND business_unit_id=$2',[customerId,businessUnitId]);
  if(!result.rows[0]) throw new HttpError(400,'INVALID_CUSTOMER','Customer does not belong to this business unit.');
}

function mapSummary(row:EstimateRow){return {id:row.id,customerId:row.customer_id,customerName:row.customer_name??null,estimateNumber:row.estimate_number,status:row.effective_status??row.status,workOrderId:row.work_order_id??null,workOrderNumber:row.work_order_number??null,workOrderStatus:row.work_order_status??null,scheduleEntryId:row.schedule_entry_id??null,scheduledStart:row.starts_at??null,scheduledEnd:row.ends_at??null,currency:row.currency,subtotalCents:Number(row.subtotal_cents),taxCents:Number(row.tax_cents),totalCents:Number(row.total_cents),validUntil:row.valid_until,notes:row.notes,createdAt:row.created_at,updatedAt:row.updated_at};}
function mapLine(row:LineRow){return{id:row.id,position:row.position,description:row.description,quantity:Number(row.quantity),unitPriceCents:Number(row.unit_price_cents),lineTotalCents:Number(row.line_total_cents)};}

async function loadEstimate(businessUnitId:string,estimateId:string){
  const result=await pool.query<EstimateRow>(`SELECT e.*,c.display_name AS customer_name,l.effective_status,l.work_order_id,l.work_order_number,l.work_order_status,l.schedule_entry_id,l.starts_at,l.ends_at FROM estimates e JOIN customers c ON c.id=e.customer_id JOIN estimate_lifecycle l ON l.id=e.id WHERE e.id=$1 AND e.business_unit_id=$2`,[estimateId,businessUnitId]);
  const row=result.rows[0]; if(!row) throw new HttpError(404,'ESTIMATE_NOT_FOUND','Estimate not found.');
  const lines=await pool.query<LineRow>(`SELECT id,position,description,quantity::text,unit_price_cents::text,line_total_cents::text FROM estimate_lines WHERE estimate_id=$1 ORDER BY position,id`,[estimateId]);
  return {...mapSummary(row),lines:lines.rows.map(mapLine)};
}

export async function listEstimates(userId:string,businessUnitId:string,query:ListQuery){
  await assertBusinessUnitPermission(userId,businessUnitId,'estimates.read');
  const result=await pool.query<EstimateRow>(
    `SELECT e.*,c.display_name AS customer_name,l.effective_status,l.work_order_id,l.work_order_number,l.work_order_status,l.schedule_entry_id,l.starts_at,l.ends_at FROM estimates e JOIN customers c ON c.id=e.customer_id JOIN estimate_lifecycle l ON l.id=e.id
     WHERE e.business_unit_id=$1 AND ($2::text IS NULL OR l.effective_status=$2) AND ($3::uuid IS NULL OR e.customer_id=$3)
       AND ($4::text IS NULL OR e.estimate_number ILIKE '%'||$4||'%' OR c.display_name ILIKE '%'||$4||'%')
     ORDER BY e.created_at DESC LIMIT $5 OFFSET $6`,
    [businessUnitId,query.status??null,query.customerId??null,query.search||null,query.limit,query.offset]);
  return {data:result.rows.map(mapSummary),meta:paginationMeta(query,result.rows.length)};
}

export async function getEstimate(userId:string,businessUnitId:string,estimateId:string){await assertBusinessUnitPermission(userId,businessUnitId,'estimates.read');return loadEstimate(businessUnitId,estimateId);}

export async function createEstimate(userId:string,businessUnitId:string,input:CreateInput){
  await assertBusinessUnitPermission(userId,businessUnitId,'estimates.write');
  const {calculated,subtotal}=calculateLines(input.lines); const total=subtotal+input.taxCents;
  const client=await pool.connect();
  try{await client.query('BEGIN');await validateCustomer(client,businessUnitId,input.customerId);
    const estimateNumber=await nextDocumentNumber(client,businessUnitId,'estimate');
    const result=await client.query<{id:string}>(
      `INSERT INTO estimates (business_unit_id,customer_id,estimate_number,currency,subtotal_cents,tax_cents,total_cents,valid_until,notes,created_by_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [businessUnitId,input.customerId,estimateNumber,input.currency,subtotal,input.taxCents,total,input.validUntil??null,input.notes??null,userId]);
    const id=result.rows[0]?.id; if(!id) throw new HttpError(500,'ESTIMATE_CREATE_FAILED','Estimate could not be created.');
    for(const line of calculated){await client.query(`INSERT INTO estimate_lines (estimate_id,position,description,quantity,unit_price_cents,line_total_cents) VALUES ($1,$2,$3,$4,$5,$6)`,[id,line.position,line.description,line.quantity,line.unitPriceCents,line.lineTotalCents]);}
    await client.query('COMMIT'); await writeAuditEvent({actorUserId:userId,businessUnitId,action:'estimate.created',resourceType:'estimate',resourceId:id,metadata:{estimateNumber,totalCents:total}}); return loadEstimate(businessUnitId,id);
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export async function updateEstimate(userId:string,businessUnitId:string,estimateId:string,input:UpdateInput){
  await assertBusinessUnitPermission(userId,businessUnitId,'estimates.write');
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const result=await client.query<EstimateRow>('SELECT * FROM estimates WHERE id=$1 AND business_unit_id=$2 FOR UPDATE',[estimateId,businessUnitId]);
    const record=result.rows[0];if(!record)throw new HttpError(404,'ESTIMATE_NOT_FOUND','Estimate not found.');
    const current=mapSummary(record);const tax=input.taxCents??current.taxCents;
    if(input.status==='completed'&&current.status!=='accepted'&&current.status!=='completed')throw new HttpError(409,'ESTIMATE_NOT_ACCEPTED','Accept the estimate before marking the work completed.');
    const lifecycle=(await client.query<{effective_status:string;schedule_entry_id:string|null}>('SELECT effective_status,schedule_entry_id FROM estimate_lifecycle WHERE id=$1',[estimateId])).rows[0]!;
    if(input.status==='completed'&&!lifecycle.schedule_entry_id)throw new HttpError(409,'ESTIMATE_NOT_SCHEDULED','Schedule the accepted estimate before completing it.');
    if((current.status==='completed'||lifecycle.effective_status==='completed')&&(input.lines||input.taxCents!==undefined||input.validUntil!==undefined||input.status&&input.status!=='completed'&&input.status!=='void'))throw new HttpError(409,'COMPLETED_ESTIMATE_LOCKED','Completed estimates cannot be reopened or repriced. Void the estimate if necessary.');
    if(input.status==='accepted'&&current.status!=='accepted'&&current.status!=='sent'&&current.status!=='draft')throw new HttpError(409,'ESTIMATE_ACCEPTANCE_INVALID','Only an open estimate can be accepted.');
    let subtotal=current.subtotalCents;
    if(input.lines){const calc=calculateLines(input.lines);subtotal=calc.subtotal;await client.query('DELETE FROM estimate_lines WHERE estimate_id=$1',[estimateId]);for(const line of calc.calculated){await client.query(`INSERT INTO estimate_lines (estimate_id,position,description,quantity,unit_price_cents,line_total_cents) VALUES ($1,$2,$3,$4,$5,$6)`,[estimateId,line.position,line.description,line.quantity,line.unitPriceCents,line.lineTotalCents]);}}
    await client.query(`UPDATE estimates SET status=$3,tax_cents=$4,subtotal_cents=$5,total_cents=$6,valid_until=$7,notes=$8 WHERE id=$1 AND business_unit_id=$2`,[estimateId,businessUnitId,input.status??current.status,tax,subtotal,subtotal+tax,input.validUntil===undefined?current.validUntil:input.validUntil,input.notes===undefined?current.notes:input.notes]);
    await client.query('COMMIT');await writeAuditEvent({actorUserId:userId,businessUnitId,action:'estimate.updated',resourceType:'estimate',resourceId:estimateId,metadata:{status:input.status??current.status}});return loadEstimate(businessUnitId,estimateId);
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

/** Explicitly schedule accepted work, creating a linked calendar entry and job atomically.
 * The estimate row lock makes duplicate taps/retries serialize. The lifecycle view
 * also recognizes existing correctly linked jobs scheduled through other clients.
 */
export async function scheduleEstimate(userId:string,businessUnitId:string,estimateId:string,input:ScheduleInput){
 for(const permission of ['estimates.write','scheduling.write','work_orders.write'])await assertBusinessUnitPermission(userId,businessUnitId,permission);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const e=(await client.query<EstimateRow>('SELECT * FROM estimates WHERE id=$1 AND business_unit_id=$2 FOR UPDATE',[estimateId,businessUnitId])).rows[0];
  if(!e)throw new HttpError(404,'ESTIMATE_NOT_FOUND','Estimate not found.');
  if(!['accepted','completed'].includes(e.status))throw new HttpError(409,'ESTIMATE_NOT_ACCEPTED','Record customer acceptance before scheduling.');
  if(Date.parse(input.endsAt)<=Date.parse(input.startsAt))throw new HttpError(400,'INVALID_SCHEDULE_RANGE','End must be after start.');
  const linked=(await client.query<{schedule_entry_id:string|null;starts_at:Date|null;ends_at:Date|null}>('SELECT schedule_entry_id,starts_at,ends_at FROM estimate_lifecycle WHERE id=$1',[estimateId])).rows[0];
  if(linked?.schedule_entry_id){
   if(linked.starts_at?.getTime()!==Date.parse(input.startsAt)||linked.ends_at?.getTime()!==Date.parse(input.endsAt))throw new HttpError(409,'ESTIMATE_ALREADY_SCHEDULED','This estimate already has a linked booking. Manage its appointment in Schedule.');
   await client.query('COMMIT');
   return loadEstimate(businessUnitId,estimateId);
  }
  const jobs=(await client.query<{id:string;status:string;customer_id:string;business_unit_id:string;source_service_request_id:string|null;schedule_entry_id:string|null}>(`SELECT id,status,customer_id,business_unit_id,source_service_request_id,schedule_entry_id FROM work_orders WHERE estimate_id=$1 AND status<>'cancelled' ORDER BY id FOR UPDATE`,[estimateId])).rows;
  if(jobs.length>1||jobs.some(j=>j.customer_id!==e.customer_id||j.business_unit_id!==businessUnitId||j.source_service_request_id||!['draft','scheduled'].includes(j.status)))throw new HttpError(409,'ESTIMATE_JOB_CONFLICT','Review existing linked jobs before scheduling this estimate.');
  const existing=jobs[0];
  if(existing?.schedule_entry_id){
   const old=(await client.query<{status:string}>('SELECT status FROM schedule_entries WHERE id=$1 FOR UPDATE',[existing.schedule_entry_id])).rows[0];
   if(old&&old.status!=='cancelled')throw new HttpError(409,'ESTIMATE_SCHEDULE_CONFLICT','Review the existing linked appointment before scheduling again.');
  }
  const schedule=(await client.query<{id:string}>(`INSERT INTO schedule_entries(business_unit_id,customer_id,title,description,entry_type,starts_at,ends_at,status,metadata)
     VALUES($1,$2,$3,$4,'work',$5,$6,'scheduled',jsonb_build_object('estimateId',$7::text)) RETURNING id`,[businessUnitId,e.customer_id,input.title,e.notes,input.startsAt,input.endsAt,estimateId])).rows[0]!;
  let jobId:string;
  if(existing){
   await client.query(`UPDATE work_orders SET schedule_entry_id=$2,scheduled_start=$3,scheduled_end=$4,status='scheduled',title=$5 WHERE id=$1`,[existing.id,schedule.id,input.startsAt,input.endsAt,input.title]);
   jobId=existing.id;
  }else{
   jobId=(await client.query<{id:string}>(`INSERT INTO work_orders(business_unit_id,customer_id,estimate_id,schedule_entry_id,work_order_number,title,description,status,scheduled_start,scheduled_end)
   VALUES($1,$2,$3,$4,format('JOB-%s-%s',to_char(CURRENT_DATE,'YYYY'),lpad(nextval('work_order_auto_number_seq')::text,6,'0')),$5,$6,'scheduled',$7,$8) RETURNING id`,[businessUnitId,e.customer_id,estimateId,schedule.id,input.title,e.notes,input.startsAt,input.endsAt])).rows[0]!.id;
  }
  await client.query("UPDATE estimates SET status='completed' WHERE id=$1",[estimateId]);
  await client.query(`INSERT INTO audit_log(actor_user_id,business_unit_id,action,resource_type,resource_id,metadata)
    VALUES($1,$2,'estimate.scheduled','estimate',$3,jsonb_build_object('scheduleEntryId',$4::text,'workOrderId',$5::text))`,[userId,businessUnitId,estimateId,schedule.id,jobId]);
  await client.query('COMMIT');
  return loadEstimate(businessUnitId,estimateId);
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
