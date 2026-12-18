import {onboarding} from './personnel.service.js';
import {handleOnboarding,personnelLimit} from './personnel.routes.js';
import type { Request } from 'express';
import { Router } from 'express';
import { requireRouteParam } from '../../lib/route-param.js';
import { requireAuth } from '../../middleware/auth.js';
import { createEmployeeSchema, employeeListQuerySchema, updateEmployeeSchema } from './admin-employee.schemas.js';
import { createEmployee, listEmployees, updateEmployee } from './admin-employee.service.js';

import { inviteEmployeeAccount, resetEmployeePassword } from './admin-employee-account.service.js';

export const adminEmployeeRouter=Router({mergeParams:true});
adminEmployeeRouter.get('/:employeeId/onboarding/checklist',requireAuth,async(req,res)=>{
 const {data}=await onboarding(req.auth!.userId,requireRouteParam(req,'businessUnitId'),requireRouteParam(req,'employeeId'));
 res.set('Cache-Control','no-store').json({data:{hireDate:data.hire,checklist:data.checklist}});
});
adminEmployeeRouter.get('/:employeeId/onboarding',requireAuth,handleOnboarding(true));
adminEmployeeRouter.post('/:employeeId/onboarding',requireAuth,personnelLimit,handleOnboarding(true));
function requestMetadata(req: Request) { return { ipAddress: req.ip ?? null, userAgent: req.get('user-agent') ?? null }; }

adminEmployeeRouter.get('/',requireAuth,async(req,res)=>{const businessUnitId=requireRouteParam(req,'businessUnitId');res.json(await listEmployees(req.auth!.userId,businessUnitId,employeeListQuerySchema.parse(req.query)));});
adminEmployeeRouter.post('/',requireAuth,async(req,res)=>{const businessUnitId=requireRouteParam(req,'businessUnitId');res.status(201).json({data:await createEmployee(req.auth!.userId,businessUnitId,createEmployeeSchema.parse(req.body))});});
adminEmployeeRouter.patch('/:employeeId',requireAuth,async(req,res)=>{const businessUnitId=requireRouteParam(req,'businessUnitId');const employeeId=requireRouteParam(req,'employeeId');res.json({data:await updateEmployee(req.auth!.userId,businessUnitId,employeeId,updateEmployeeSchema.parse(req.body))});});

adminEmployeeRouter.post('/:employeeId/invite',requireAuth,async(req,res)=>{
  const businessUnitId=requireRouteParam(req,'businessUnitId');
  const employeeId=requireRouteParam(req,'employeeId');
  res.status(202).json({data:await inviteEmployeeAccount(req.auth!.userId,businessUnitId,employeeId,requestMetadata(req))});
});
adminEmployeeRouter.post('/:employeeId/password-reset',requireAuth,async(req,res)=>{
  const businessUnitId=requireRouteParam(req,'businessUnitId');
  const employeeId=requireRouteParam(req,'employeeId');
  res.status(202).json({data:await resetEmployeePassword(req.auth!.userId,businessUnitId,employeeId,requestMetadata(req))});
});
