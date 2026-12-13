import { Router, type Request } from 'express';
import {getField,mutateField} from './field.service.js';
import { pool } from '../../db/pool.js';
import { HttpError } from '../../lib/http-error.js';
import { loginRateLimiter, loginAccountRateLimiter } from '../auth/auth.routes.js';
import { loginSchema } from '../auth/auth.schemas.js';
import { createSession, authenticateSessionToken, revokeSession, type AuthContext } from '../auth/auth.service.js';

export const scoutRouter = Router();
const metadata = (req: Request) => ({ipAddress:req.ip??null,userAgent:req.get('user-agent')??null});
async function profile(user: {id:string;email:string;displayName:string}) {
  const result=await pool.query<{id:string;businessUnitId:string;businessName:string;displayName:string}>(`
    SELECT e.id,e.business_unit_id AS "businessUnitId",b.name AS "businessName",e.display_name AS "displayName"
    FROM employees e JOIN business_units b ON b.id=e.business_unit_id
    JOIN users u ON u.id=e.user_id
    WHERE e.user_id=$1 AND e.status='active' AND b.status='active' AND u.status='active'
    ORDER BY b.name,e.id`,[user.id]);
  if(!result.rows.length) throw new HttpError(403,'SCOUT_ACCESS_DENIED','No active employee profile is linked to this account.');
  return {user,employment:result.rows};
}
function identity(auth:AuthContext){return {id:auth.userId,email:auth.email,displayName:auth.displayName};}
scoutRouter.use((req,res,next)=>{
  res.setHeader('Cache-Control','private, no-store');
  if(req.get('origin')||req.get('sec-fetch-site')) return next(new HttpError(403,'SCOUT_NATIVE_ONLY','Scout authentication requires the native application.'));
  next();
});
scoutRouter.post('/session/login',loginRateLimiter,loginAccountRateLimiter,async(req,res)=>{
  const input=loginSchema.parse(req.body);
  const session=await createSession(input.email,input.password,metadata(req),12,'scout',input.otp?{otp:input.otp}:{});
  try {
    const data=await profile(session.user);
    res.json({data:{token:session.token,expiresAt:session.expiresAt,profile:data}});
  } catch(error) {
    const auth=await authenticateSessionToken(session.token,'scout');
    await revokeSession(auth.sessionId,auth.userId,metadata(req));
    throw error;
  }
});
scoutRouter.use(async(req,_res,next)=>{
  const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.get('authorization')??'');
  if(!match) throw new HttpError(401,'UNAUTHENTICATED','Scout authentication is required.');
  req.auth=await authenticateSessionToken(match[1]!,'scout');
  next();
});
scoutRouter.get('/me',async(req,res)=>{res.json({data:await profile(identity(req.auth!))});});
scoutRouter.post('/session/logout',async(req,res)=>{
  await revokeSession(req.auth!.sessionId,req.auth!.userId,metadata(req));
  res.status(204).end();
});
// Explicit grants are required independently of successful employee authentication.
scoutRouter.get('/field/:unitId/access',async(req,res)=>{
 const unitId=req.params.unitId;
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(unitId))throw new HttpError(400,'INVALID_UNIT','Invalid business unit.');
 const result=await pool.query<{id:string}>(`
 SELECT e.id FROM employees e
 JOIN scout_field_grants g ON g.employee_id=e.id AND g.revoked_at IS NULL
 JOIN business_units b ON b.id=e.business_unit_id
 JOIN users u ON u.id=e.user_id
 WHERE e.user_id=$1 AND e.business_unit_id=$2 AND e.status='active' AND b.status='active' AND u.status='active'
 `,[req.auth!.userId,unitId]);
 if(!result.rows.length)throw new HttpError(403,'SCOUT_FIELD_DENIED','Scout field access has not been granted.');
 res.json({data:{employeeId:result.rows[0]!.id,fieldEnabled:process.env.SCOUT_FIELD_ENABLED==='true'}});
});
scoutRouter.get('/field/:unitId',async(req,res)=>{res.json({data:await getField(req.auth!.userId,req.params.unitId)});});
scoutRouter.post('/field/:unitId/mutations',async(req,res)=>{res.json({data:await mutateField(req.auth!.userId,req.params.unitId,req.body)});});

