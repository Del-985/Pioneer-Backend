import { Router, type Request } from 'express';
import { z } from 'zod';
import { beginEnrollment, finishEnrollment, disableMfa, mfaStatus, revokeTrusted } from '../auth/mfa.service.js';
import { HttpError } from '../../lib/http-error.js';
import { markMobileAuthenticated } from '../../middleware/auth.js';
import { loginRateLimiter, loginAccountRateLimiter } from '../auth/auth.routes.js';
import { loginSchema } from '../auth/auth.schemas.js';
import { createSession,authenticateSessionToken,getAccessSummary,revokeSession } from '../auth/auth.service.js';
import { adminOverviewRouter } from '../admin/admin-overview.routes.js';
import { adminBusinessUnitRouter } from '../business-units/admin-business-unit.routes.js';
import { adminLegalEntityRouter } from '../legal-entities/admin-legal-entity.routes.js';
import { adminUserRouter } from '../users/admin-user.routes.js';
import { healthRouter } from '../health/health.routes.js';
import { allowedMobileOperation,hasMobileAdminAccess } from './admin-mobile-policy.js';

import { adminSiteRouter } from '../sites/admin-site.routes.js';
import { adminConsolidatedReportRouter } from '../reporting/admin-reporting.routes.js';
import { adminAccessRouter } from '../access/admin-access.routes.js';
import { listSessions,revokeOwnSession,revokeOtherSessions } from '../auth/session.service.js';
import { changePassword } from '../auth/password-management.service.js';
import { changePasswordSchema } from '../auth/auth.schemas.js';
import { requireRouteParam } from '../../lib/route-param.js';
export const adminMobileRouter=Router();
const meta=(req:Request)=>({ipAddress:req.ip??null,userAgent:req.get('user-agent')??null});
adminMobileRouter.use((req,res,next)=>{
 res.setHeader('Cache-Control','private, no-store');
 if(process.env.ADMIN_MOBILE_ENABLED!=='true')return next(new HttpError(503,'ADMIN_MOBILE_DISABLED','Native administration is not enabled.'));
 if(req.get('origin')||req.get('sec-fetch-site')||req.get('cookie'))return next(new HttpError(403,'ADMIN_MOBILE_NATIVE_ONLY','Native administration requires an isolated native session.'));
 next();
});
adminMobileRouter.post('/session/login',loginRateLimiter,loginAccountRateLimiter,async(req,res)=>{
 const input=loginSchema.extend({trustedToken:z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional()}).parse(req.body);
 const session=await createSession(input.email,input.password,meta(req),4,'admin_mobile',{
  ...(input.otp?{otp:input.otp}:{}),
  ...(input.trustedToken?{trustedToken:input.trustedToken}:{}),
  ...(input.rememberDevice?{rememberDevice:true,deviceName:'Pioneer Admin Android'}:{})
 });
 try{
  const access=await getAccessSummary(session.user.id);
  if(!hasMobileAdminAccess(access))throw new HttpError(403,'ADMIN_MOBILE_DENIED','Administrative access is required.');
  res.json({data:{token:session.token,expiresAt:session.expiresAt,user:session.user,access,...(session.trustedDevice?{trustedDevice:session.trustedDevice}:{})}});
 }catch(error){
  if(session.trustedDevice)await revokeTrusted(session.user.id,session.trustedDevice.id);
  const auth=await authenticateSessionToken(session.token,'admin_mobile');
  await revokeSession(auth.sessionId,auth.userId,meta(req));
  throw error;
 }
});
adminMobileRouter.use(async(req,_res,next)=>{
 const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.get('authorization')??'');
 if(!match)throw new HttpError(401,'UNAUTHENTICATED','Native administration authentication is required.');
 req.auth=await authenticateSessionToken(match[1]!,'admin_mobile');
 next();
});
adminMobileRouter.post('/session/logout',async(req,res)=>{
 await revokeSession(req.auth!.sessionId,req.auth!.userId,meta(req));
 res.status(204).end();
});
adminMobileRouter.use(async(req,_res,next)=>{
 const access=await getAccessSummary(req.auth!.userId);
 if(!hasMobileAdminAccess(access))throw new HttpError(403,'ADMIN_MOBILE_DENIED','Administrative access is required.');
 markMobileAuthenticated(req);
 next();
});
adminMobileRouter.get('/me',async(req,res)=>{
 const {userId:id,email,displayName}=req.auth!;
 res.json({data:{user:{id,email,displayName},access:await getAccessSummary(id)}});
});
adminMobileRouter.get('/account/sessions',async(req,res)=>res.json({data:await listSessions(req.auth!.userId,req.auth!.sessionId)}));
adminMobileRouter.delete('/account/sessions/:sessionId',async(req,res)=>{await revokeOwnSession(req.auth!.userId,requireRouteParam(req,'sessionId'),meta(req));res.status(204).end();});
adminMobileRouter.post('/account/sessions/revoke-others',async(req,res)=>res.json({data:{revoked:await revokeOtherSessions(req.auth!.userId,req.auth!.sessionId,meta(req))}}));
adminMobileRouter.post('/account/password/change',loginRateLimiter,async(req,res)=>{const input=changePasswordSchema.parse(req.body);await changePassword(req.auth!.userId,input.currentPassword,input.newPassword,req.auth!.sessionId,meta(req));res.status(204).end();});
// MFA management is scoped to the authenticated native administrator's own account.
// Native device trust is audience-bound; no web cookies or arbitrary user IDs.
const mfaPassword=z.object({password:z.string().min(1).max(200)});
const mfaCode=z.string().trim().regex(/^(?:\d{6}|[a-fA-F0-9]{32})$/);
adminMobileRouter.get('/account/mfa',async(req,res)=>res.json({data:await mfaStatus(req.auth!.userId)}));
adminMobileRouter.post('/account/mfa/setup',loginRateLimiter,async(req,res)=>{
 const input=mfaPassword.parse(req.body);
 res.json({data:await beginEnrollment(req.auth!.userId,input.password)});
});
adminMobileRouter.post('/account/mfa/confirm',loginRateLimiter,async(req,res)=>{
 const input=mfaPassword.extend({setupToken:z.string().min(30).max(1024),otp:z.string().regex(/^\d{6}$/)}).parse(req.body);
 res.json({data:await finishEnrollment(req.auth!.userId,input.password,input.setupToken,input.otp)});
});
adminMobileRouter.post('/account/mfa/disable',loginRateLimiter,async(req,res)=>{
 const input=mfaPassword.extend({otp:mfaCode}).parse(req.body);
 await disableMfa(req.auth!.userId,input.password,input.otp);
 res.status(204).end();
});
adminMobileRouter.delete('/account/mfa/devices/:deviceId',async(req,res)=>{
 await revokeTrusted(req.auth!.userId,z.string().uuid().parse(requireRouteParam(req,'deviceId')));
 res.status(204).end();
});
adminMobileRouter.delete('/account/mfa/devices',async(req,res)=>{
 await revokeTrusted(req.auth!.userId);
 res.status(204).end();
});
adminMobileRouter.use((req,_res,next)=>{
 if(!allowedMobileOperation(req.method,req.path))return next(new HttpError(403,'ADMIN_MOBILE_OPERATION_DENIED','This operation is not enabled for mobile administration.'));
 next();
});
adminMobileRouter.use('/overview',adminOverviewRouter);
adminMobileRouter.use('/business-units',adminBusinessUnitRouter);
adminMobileRouter.use('/legal-entities',adminLegalEntityRouter);
adminMobileRouter.use('/users',adminUserRouter);
adminMobileRouter.use('/health',healthRouter);

adminMobileRouter.use('/sites',adminSiteRouter);
adminMobileRouter.use('/reporting',adminConsolidatedReportRouter);
adminMobileRouter.use('/access',adminAccessRouter);
