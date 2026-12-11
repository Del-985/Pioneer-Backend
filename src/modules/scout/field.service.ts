import {z} from 'zod';
import {createHash} from 'node:crypto';
import {pool} from '../../db/pool.js';
import {HttpError} from '../../lib/http-error.js';
import {applyMutation,applyAppointmentSet,type Snapshot,services,statuses} from './field-domain.js';
import {dispositions} from './domain.js';
import type {PoolClient} from 'pg';
import {assignedTerritories,listTerritories,saveTerritory,archiveTerritory,territoryInput} from './territory.service.js';
import {hasBusinessUnitPermission,assertBusinessUnitPermission} from '../access/authorization.service.js';
import {writeAuditEvent} from '../audit/admin-audit.service.js';
import {interactionRemovalInput,removeInteraction} from './interaction-removal.js';
async function territoryAdmin(userId:string,unitId:string){
 if(!await hasBusinessUnitPermission(userId,unitId,'scout.territories.write'))return {};
 const eligible=await pool.query<{id:string;displayName:string}>(`SELECT e.id,e.display_name AS "displayName" FROM employees e JOIN scout_field_grants g ON g.employee_id=e.id AND g.revoked_at IS NULL JOIN users u ON u.id=e.user_id AND u.status='active' WHERE e.business_unit_id=$1 AND e.status='active' ORDER BY e.display_name,e.id`,[unitId]);
 return {territoryAdmin:{territories:await listTerritories(unitId),employees:eligible.rows}};
}
async function adminCapabilities(userId:string,unitId:string){
 return {...await territoryAdmin(userId,unitId),interactionAdmin:await hasBusinessUnitPermission(userId,unitId,'scout.interactions.remove')};
}
const id=z.string().uuid(), revision=z.number().int().min(0).max(2147483646);
const coordinate=z.object({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)}).strict();
const visit=z.object({id,address:z.string().trim().min(5).max(300),coordinate,disposition:z.enum(dispositions),note:z.string().max(1000)}).strict();
const lead=z.object({id,propertyId:z.string().min(5).max(300),name:z.string().trim().min(1).max(150),phone:z.string().max(25),email:z.string().max(254).default(''),services:z.array(z.enum(services)).max(services.length).default([]),frequency:z.enum(['one_time','recurring','undecided']).default('undecided'),status:z.enum(statuses).default('appointment_requested'),notes:z.string().max(2000).default(''),followUp:z.string().max(10).default(''),consent:z.boolean().default(false),label:z.string().max(150).optional()}).strict();
const appointment=z.object({id,leadId:id,start:z.string().datetime(),end:z.string().datetime(),notes:z.string().max(2000),status:z.enum(['scheduled','completed','cancelled','no_show'])}).strict();
const base={id,at:z.string().datetime()};
export const mutationSchema=z.discriminatedUnion('kind',[
 z.object({...base,kind:z.literal('visit'),input:visit}).strict(),
 z.object({...base,kind:z.literal('lead'),input:lead,expectedRevision:revision}).strict(),
 z.object({...base,kind:z.literal('appointment'),input:appointment,expectedRevision:revision}).strict(),
 z.object({...base,kind:z.literal('appointment_set'),input:z.object({visit,lead}).strict(),expectedRevision:revision}).strict()
]);
const empty=():Snapshot=>({properties:[],leads:[],appointments:[]});
function enabled(){if(process.env.SCOUT_FIELD_ENABLED!=='true')throw new HttpError(503,'SCOUT_FIELD_DISABLED','Field release is not enabled.');}
async function authorized(c:PoolClient,userId:string,unitId:string){
 enabled();if(!id.safeParse(unitId).success)throw new HttpError(400,'INVALID_UNIT','Invalid business unit.');
 const r=await c.query<{id:string}>(`SELECT e.id FROM employees e JOIN scout_field_grants g ON g.employee_id=e.id AND g.revoked_at IS NULL JOIN business_units b ON b.id=e.business_unit_id JOIN users u ON u.id=e.user_id WHERE e.user_id=$1 AND e.business_unit_id=$2 AND e.status='active' AND b.status='active' AND u.status='active' FOR SHARE OF e,g,b,u`,[userId,unitId]);
 if(r.rows.length!==1)throw new HttpError(403,'SCOUT_FIELD_DENIED','A single active field grant is required.');
 return r.rows[0]!.id;
}
async function transaction<T>(fn:(c:PoolClient)=>Promise<T>):Promise<T>{const c=await pool.connect();try{await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
export async function getField(userId:string,unitId:string){const snapshot=await transaction(async c=>{const employee=await authorized(c,userId,unitId);const r=await c.query<{snapshot:Snapshot}>('SELECT snapshot FROM scout_field_snapshots WHERE business_unit_id=$1',[unitId]);return {...(r.rows[0]?.snapshot??empty()),territories:await assignedTerritories(c,unitId,employee)};});return {...snapshot,...await adminCapabilities(userId,unitId)};}
export async function removeScoutInteraction(userId:string,unitId:string,raw:unknown,source:'scout'|'admin'){
 if(!id.safeParse(unitId).success)throw new HttpError(400,'INVALID_UNIT','Invalid business unit.');
 const input=interactionRemovalInput.parse(raw);
 await assertBusinessUnitPermission(userId,unitId,'scout.interactions.remove');
 await transaction(async c=>{
  if(source==='scout')await authorized(c,userId,unitId);
  const r=await c.query<{snapshot:Snapshot}>('SELECT snapshot FROM scout_field_snapshots WHERE business_unit_id=$1 FOR UPDATE',[unitId]);
  if(!r.rows[0])throw new HttpError(404,'SCOUT_NOT_FOUND','No interaction records exist.');
  let result:ReturnType<typeof removeInteraction>;
  try{result=removeInteraction(r.rows[0].snapshot,input);}catch(e){throw new HttpError(409,'SCOUT_CONFLICT',e instanceof Error?e.message:'Interaction removal conflict.');}
  await c.query('UPDATE scout_field_snapshots SET snapshot=$2::jsonb,updated_at=now() WHERE business_unit_id=$1',[unitId,JSON.stringify(result.snapshot)]);
  // Audit and removal commit atomically. Keep original mutation receipts so retries cannot recreate a deleted visit.
  await c.query(`INSERT INTO audit_log(actor_user_id,business_unit_id,action,resource_type,resource_id,metadata) VALUES($1,$2,'scout.interaction.removed','scout_interaction',$3,$4::jsonb)`,[userId,unitId,result.visit.id,JSON.stringify({source,disposition:result.visit.disposition,originalEmployeeId:result.visit.employeeId,originalAt:result.visit.at,removedLeadId:result.removedLeadId,propertyRemoved:result.propertyRemoved,restrictionCorrected:result.visit.disposition==='do_not_knock'})]);
 });
}
export async function mutateField(userId:string,unitId:string,raw:unknown){
 if(raw&&typeof raw==='object'&&'kind' in raw&&raw.kind==='interaction_remove'){
  const command=z.object({kind:z.literal('interaction_remove'),input:interactionRemovalInput}).strict().parse(raw);
  await removeScoutInteraction(userId,unitId,command.input,'scout');
  return getField(userId,unitId);
 }
 if(raw&&typeof raw==='object'&&'kind' in raw&&(raw.kind==='territory_save'||raw.kind==='territory_archive')){
  const command=z.discriminatedUnion('kind',[
   z.object({kind:z.literal('territory_save'),territoryId:id.nullable(),input:territoryInput}).strict(),
   z.object({kind:z.literal('territory_archive'),territoryId:id,revision:z.number().int().positive()}).strict()
  ]).parse(raw);
  await transaction(c=>authorized(c,userId,unitId));
  await assertBusinessUnitPermission(userId,unitId,'scout.territories.write');
  if(command.kind==='territory_save'){
   const saved=await saveTerritory(unitId,command.territoryId,command.input);
   await writeAuditEvent({actorUserId:userId,businessUnitId:unitId,action:command.territoryId?'scout.territory.updated':'scout.territory.created',resourceType:'scout_territory',resourceId:saved.id,metadata:{revision:saved.revision,source:'scout'}});
  }else{
   await archiveTerritory(unitId,command.territoryId,command.revision);
   await writeAuditEvent({actorUserId:userId,businessUnitId:unitId,action:'scout.territory.archived',resourceType:'scout_territory',resourceId:command.territoryId,metadata:{source:'scout'}});
  }
  return getField(userId,unitId);
 }
 const m=mutationSchema.parse(raw);const hash=createHash('sha256').update(JSON.stringify(m)).digest('hex');
 const snapshotResult=await transaction(async c=>{
 const employee=await authorized(c,userId,unitId);
 await c.query('INSERT INTO scout_field_snapshots(business_unit_id) VALUES ($1) ON CONFLICT DO NOTHING',[unitId]);
 const r=await c.query<{snapshot:Snapshot}>('SELECT snapshot FROM scout_field_snapshots WHERE business_unit_id=$1 FOR UPDATE',[unitId]);const snapshot=r.rows[0]!.snapshot;
 const receipt=await c.query<{employee_id:string;payload_hash:string}>('SELECT employee_id,payload_hash FROM scout_mutation_receipts WHERE business_unit_id=$1 AND mutation_id=$2',[unitId,m.id]);
 if(receipt.rows.length){if(receipt.rows[0]!.employee_id!==employee||receipt.rows[0]!.payload_hash!==hash)throw new HttpError(409,'MUTATION_CONFLICT','Mutation ID already used.');return {...snapshot,territories:await assignedTerritories(c,unitId,employee)};}
 const at=new Date().toISOString();let next:Snapshot;
 try{
 if(m.kind==='appointment_set'){if(m.input.visit.id!==m.id)throw Error('Visit ID mismatch.');next=applyAppointmentSet(snapshot,m.input.visit,m.input.lead,employee,at,m.expectedRevision);}
 else {if(m.kind==='visit'&&(m.input.id!==m.id||m.input.disposition==='appointment_set'))throw Error('Appointment Set requires a lead.');if(m.kind==='lead'&&m.expectedRevision===0)throw Error('New leads require Appointment Set.');next=applyMutation(snapshot,{...m,at},employee);}
 }catch(e){throw new HttpError(409,'SCOUT_CONFLICT',e instanceof Error?e.message:'Field record conflict.');}
 const json=JSON.stringify(next);if(Buffer.byteLength(json)>6*1024*1024)throw new HttpError(413,'SCOUT_CAPACITY','Field capacity reached; contact administrator.');
 await c.query('UPDATE scout_field_snapshots SET snapshot=$2::jsonb,updated_at=now() WHERE business_unit_id=$1',[unitId,json]);
 await c.query('INSERT INTO scout_mutation_receipts(business_unit_id,mutation_id,employee_id,payload_hash) VALUES ($1,$2,$3,$4)',[unitId,m.id,employee,hash]);
 return {...next,territories:await assignedTerritories(c,unitId,employee)};
 });
 return {...snapshotResult,...await adminCapabilities(userId,unitId)};
}
