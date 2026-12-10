import {z} from 'zod';
import type {PoolClient} from 'pg';
import {pool} from '../../db/pool.js';
import {HttpError} from '../../lib/http-error.js';
import {validBoundary,type Territory} from './territory-domain.js';
const uuid=z.string().uuid();
export const territoryInput=z.object({name:z.string().trim().min(1).max(100),color:z.string().regex(/^#[0-9a-f]{6}$/i),boundary:z.array(z.object({latitude:z.number(),longitude:z.number()}).strict()).min(3).max(100).refine(validBoundary,'Use a simple non-intersecting polygon within the continental US.'),employeeIds:z.array(uuid).max(100).refine(v=>new Set(v).size===v.length),revision:z.number().int().min(0).max(2147483646)}).strict();
export async function assignedTerritories(c:PoolClient,unit:string,employee:string):Promise<Territory[]>{
 const r=await c.query<Territory>(`SELECT t.id,t.name,t.color,t.boundary,t.revision FROM scout_territories t JOIN scout_territory_assignments a ON a.territory_id=t.id WHERE t.business_unit_id=$1 AND t.active AND a.employee_id=$2 ORDER BY t.name,t.id`,[unit,employee]);return r.rows;
}
export async function listTerritories(unit:string){
 const r=await pool.query(`SELECT t.id,t.name,t.color,t.boundary,t.revision,COALESCE((SELECT json_agg(a.employee_id ORDER BY a.employee_id) FROM scout_territory_assignments a WHERE a.territory_id=t.id),'[]'::json) AS "employeeIds" FROM scout_territories t WHERE t.business_unit_id=$1 AND t.active ORDER BY t.name,t.id`,[unit]);return r.rows;
}
export async function saveTerritory(unit:string,id:string|null,raw:unknown){
 const v=territoryInput.parse(raw),c=await pool.connect();
 try{await c.query('BEGIN');await c.query('SELECT id FROM business_units WHERE id=$1 FOR UPDATE',[unit]);
 const employees=await c.query('SELECT e.id FROM employees e JOIN scout_field_grants g ON g.employee_id=e.id AND g.revoked_at IS NULL WHERE e.business_unit_id=$1 AND e.status=\'active\' AND e.user_id IS NOT NULL AND e.id=ANY($2::uuid[]) FOR SHARE OF e,g',[unit,v.employeeIds]);
 if(employees.rows.length!==v.employeeIds.length)throw new HttpError(400,'INVALID_ASSIGNMENT','Only active, linked, granted employees in this business unit may be assigned.');
 let result;
 if(id){result=await c.query<{id:string;revision:number}>('UPDATE scout_territories SET name=$3,color=$4,boundary=$5::jsonb,revision=revision+1,updated_at=now() WHERE id=$1 AND business_unit_id=$2 AND active AND revision=$6 RETURNING id,revision',[id,unit,v.name,v.color,JSON.stringify(v.boundary),v.revision]);}
 else{if(v.revision!==0)throw new HttpError(400,'INVALID_REVISION','New territory revision must be zero.');
 const count=await c.query<{count:string}>('SELECT count(*) FROM scout_territories WHERE business_unit_id=$1 AND active',[unit]);if(Number(count.rows[0]!.count)>=100)throw new HttpError(409,'TERRITORY_LIMIT','Maximum 100 active territories per business unit.');
 result=await c.query<{id:string;revision:number}>('INSERT INTO scout_territories(business_unit_id,name,color,boundary) VALUES($1,$2,$3,$4::jsonb) RETURNING id,revision',[unit,v.name,v.color,JSON.stringify(v.boundary)]);}
 const row=result.rows[0];if(!row)throw new HttpError(409,'TERRITORY_CONFLICT','Territory was changed or removed. Refresh and try again.');
 await c.query('DELETE FROM scout_territory_assignments WHERE territory_id=$1',[row.id]);
 await c.query('INSERT INTO scout_territory_assignments(territory_id,employee_id) SELECT $1,unnest($2::uuid[])',[row.id,v.employeeIds]);await c.query('COMMIT');return row;
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
export async function archiveTerritory(unit:string,id:string,revision:number){
 const r=await pool.query('UPDATE scout_territories SET active=false,revision=revision+1,updated_at=now() WHERE business_unit_id=$1 AND id=$2 AND active AND revision=$3',[unit,id,revision]);if(!r.rowCount)throw new HttpError(409,'TERRITORY_CONFLICT','Territory changed. Refresh and try again.');
}
