import {Router} from 'express';
import {z} from 'zod';
import {pool} from '../../db/pool.js';
import {requireAuth} from '../../middleware/auth.js';
import {requireRouteParam} from '../../lib/route-param.js';
import {HttpError} from '../../lib/http-error.js';
import {assertBusinessUnitPermission,hasBusinessUnitPermission} from '../access/authorization.service.js';
import {writeAuditEvent} from '../audit/admin-audit.service.js';
import {removeScoutInteraction} from './field.service.js';
import {listTerritories,saveTerritory,archiveTerritory} from './territory.service.js';
export const adminScoutRouter=Router({mergeParams:true});
adminScoutRouter.use(requireAuth,(_req,res,next)=>{res.setHeader('Cache-Control','private, no-store');next();});
adminScoutRouter.get('/',async(req,res)=>{
 const unit=z.string().uuid().parse(requireRouteParam(req,'businessUnitId'));
 await assertBusinessUnitPermission(req.auth!.userId,unit,'employees.write');
 const staff=await pool.query(`SELECT e.id,e.display_name AS "displayName",e.status,(e.user_id IS NOT NULL) AS "linked",COALESCE(g.revoked_at IS NULL AND g.employee_id IS NOT NULL,false) AS "scoutGranted" FROM employees e LEFT JOIN scout_field_grants g ON g.employee_id=e.id WHERE e.business_unit_id=$1 ORDER BY e.display_name`,[unit]);
 const data=await pool.query('SELECT snapshot FROM scout_field_snapshots WHERE business_unit_id=$1',[unit]);
 res.json({data:{employees:staff.rows,territories:await listTerritories(unit),snapshot:data.rows[0]?.snapshot??{properties:[],leads:[],appointments:[]},interactionAdmin:await hasBusinessUnitPermission(req.auth!.userId,unit,'scout.interactions.remove'),fieldEnabled:process.env.SCOUT_FIELD_ENABLED==='true'}});
});
adminScoutRouter.put('/grants/:employeeId',async(req,res)=>{
 const unit=z.string().uuid().parse(requireRouteParam(req,'businessUnitId')),employee=z.string().uuid().parse(requireRouteParam(req,'employeeId'));
 const {enabled}=z.object({enabled:z.boolean()}).strict().parse(req.body);
 await assertBusinessUnitPermission(req.auth!.userId,unit,'employees.write');
 const result=await pool.query(`INSERT INTO scout_field_grants(employee_id,revoked_at)
 SELECT id,CASE WHEN $3::boolean THEN NULL ELSE now() END FROM employees
 WHERE id=$1 AND business_unit_id=$2 AND (NOT $3::boolean OR (status='active' AND user_id IS NOT NULL))
 ON CONFLICT(employee_id) DO UPDATE SET revoked_at=EXCLUDED.revoked_at,granted_at=CASE WHEN $3::boolean THEN now() ELSE scout_field_grants.granted_at END RETURNING employee_id`,[employee,unit,enabled]);
 if(!result.rowCount)throw new HttpError(404,'EMPLOYEE_NOT_FOUND','Eligible employee not found in this business unit.');
 await writeAuditEvent({actorUserId:req.auth!.userId,businessUnitId:unit,action:enabled?'scout.grant.created':'scout.grant.revoked',resourceType:'employee',resourceId:employee,metadata:{enabled}});
 res.json({data:{employeeId:employee,enabled}});
});

adminScoutRouter.post('/territories',async(req,res)=>{
 const unit=z.string().uuid().parse(requireRouteParam(req,'businessUnitId'));await assertBusinessUnitPermission(req.auth!.userId,unit,'employees.write');
 const saved=await saveTerritory(unit,null,req.body);await writeAuditEvent({actorUserId:req.auth!.userId,businessUnitId:unit,action:'scout.territory.created',resourceType:'scout_territory',resourceId:saved.id,metadata:{revision:saved.revision}});res.status(201).json({data:saved});
});
adminScoutRouter.put('/territories/:territoryId',async(req,res)=>{
 const unit=z.string().uuid().parse(requireRouteParam(req,'businessUnitId')),id=z.string().uuid().parse(requireRouteParam(req,'territoryId'));await assertBusinessUnitPermission(req.auth!.userId,unit,'employees.write');
 const saved=await saveTerritory(unit,id,req.body);await writeAuditEvent({actorUserId:req.auth!.userId,businessUnitId:unit,action:'scout.territory.updated',resourceType:'scout_territory',resourceId:id,metadata:{revision:saved.revision}});res.json({data:saved});
});
adminScoutRouter.post('/territories/:territoryId/archive',async(req,res)=>{
 const unit=z.string().uuid().parse(requireRouteParam(req,'businessUnitId')),id=z.string().uuid().parse(requireRouteParam(req,'territoryId'));await assertBusinessUnitPermission(req.auth!.userId,unit,'employees.write');
 const {revision}=z.object({revision:z.number().int().positive()}).strict().parse(req.body);await archiveTerritory(unit,id,revision);await writeAuditEvent({actorUserId:req.auth!.userId,businessUnitId:unit,action:'scout.territory.archived',resourceType:'scout_territory',resourceId:id,metadata:{revision}});res.status(204).end();
});

adminScoutRouter.post('/interactions/remove',async(req,res)=>{
 const unit=z.string().uuid().parse(requireRouteParam(req,'businessUnitId'));
 await removeScoutInteraction(req.auth!.userId,unit,req.body,'admin');
 res.status(204).end();
});
