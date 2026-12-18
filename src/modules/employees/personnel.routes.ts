import {rateLimit} from 'express-rate-limit';
import type {RequestHandler} from 'express';
import {PostgresRateLimitStore} from '../../lib/postgres-rate-limit-store.js';
import {requireRouteParam} from '../../lib/route-param.js';
import {onboarding} from './personnel.service.js';
export const personnelLimit=rateLimit({windowMs:900000,limit:10,skipSuccessfulRequests:true,keyGenerator:req=>req.auth!.userId,standardHeaders:'draft-8',legacyHeaders:false,store:new PostgresRateLimitStore('personnel-auth'),message:{error:{code:'PERSONNEL_LIMIT',message:'Too many unsuccessful checks. Try again in 15 minutes.'}}});
export const handleOnboarding=(admin:boolean):RequestHandler=>async(req,res)=>{
 res.set('Cache-Control','private, no-store');
 res.json(await onboarding(req.auth!.userId,requireRouteParam(req,'businessUnitId'),admin?requireRouteParam(req,'employeeId'):null,req.method==='POST'?req.body??{}:undefined));
};
