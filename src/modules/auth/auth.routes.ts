import type { CookieOptions, Request } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { beginEnrollment, finishEnrollment, disableMfa, mfaStatus, revokeTrusted } from './mfa.service.js';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../../config/env.js';
import { requireRouteParam } from '../../lib/route-param.js';
import { PostgresRateLimitStore } from '../../lib/postgres-rate-limit-store.js';
import { requireAuth } from '../../middleware/auth.js';
import { createSession, getAccessSummary, revokeSession } from './auth.service.js';
import {
  changePasswordSchema,
  loginSchema,
  requestPasswordResetSchema,
  resetPasswordSchema,
} from './auth.schemas.js';
import {
  changePassword,
  requestPasswordReset,
  resetPassword,
} from './password-management.service.js';
import {
  listSessions,
  revokeOtherSessions,
  revokeOwnSession,
} from './session.service.js';

export const authRouter = Router();

export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  store: new PostgresRateLimitStore('auth-login'),
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many login attempts. Please try again later.',
    },
  },
});

export const loginAccountRateLimiter = rateLimit({
 windowMs:15*60*1000,limit:10,standardHeaders:'draft-8',legacyHeaders:false,skipSuccessfulRequests:true,
 store:new PostgresRateLimitStore('auth-login-account'),
 keyGenerator:req=>createHash('sha256').update(typeof req.body?.email==='string'?req.body.email.trim().toLowerCase().slice(0,254):'invalid').digest('hex'),
 message:{error:{code:'RATE_LIMITED',message:'Too many sign-in attempts. Try again later.'}}
});
const passwordResetRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: new PostgresRateLimitStore('auth-password-reset'),
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many password reset requests. Please try again later.',
    },
  },
});

function cookieOptions(expires?: Date): CookieOptions {
  const isProduction = env.NODE_ENV === 'production';
  const options: CookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    path: '/',
  };

  if (expires) options.expires = expires;
  if (env.SESSION_COOKIE_DOMAIN) options.domain = env.SESSION_COOKIE_DOMAIN;

  return options;
}

function requestMetadata(req: Request) {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null,
  };
}

const trustedCookie='pioneer_trusted_device';
const trustedOptions:CookieOptions={httpOnly:true,secure:env.NODE_ENV==='production',sameSite:env.NODE_ENV==='production'?'none':'lax',path:'/api/auth'};
function readTrusted(req:Request){return req.headers.cookie?.split(';').map(v=>v.trim()).find(v=>v.startsWith(trustedCookie+'='))?.slice(trustedCookie.length+1);}
function adminBrowser(req:Request){return req.get('origin')==='https://admin.pioneerlegacyworks.com'||(env.NODE_ENV!=='production'&&req.get('origin')==='http://localhost:5173');}
authRouter.post('/login', loginRateLimiter, loginAccountRateLimiter, async (req, res) => {
  const input = loginSchema.parse(req.body);
  const admin=adminBrowser(req);
  const session = await createSession(input.email,input.password,requestMetadata(req),env.SESSION_TTL_HOURS,'web',{
   ...(input.otp?{otp:input.otp}:{}),
   ...(admin&&readTrusted(req)?{trustedToken:readTrusted(req)!}:{}),
   ...(admin&&input.rememberDevice?{rememberDevice:true}:{}),
   ...(input.deviceName?{deviceName:input.deviceName}:{}),
  });
  if(session.trustedDevice)res.cookie(trustedCookie,session.trustedDevice.token,{...trustedOptions,expires:session.trustedDevice.expiresAt});

  res.cookie(env.SESSION_COOKIE_NAME, session.token, cookieOptions(session.expiresAt));
  res.json({
    data: {
      user: session.user,
      expiresAt: session.expiresAt,
    },
  });
});

authRouter.post('/logout', requireAuth, async (req, res) => {
  const auth = req.auth!;
  await revokeSession(auth.sessionId, auth.userId, requestMetadata(req));

  res.clearCookie(env.SESSION_COOKIE_NAME, cookieOptions());
  res.status(204).end();
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const auth = req.auth!;
  const access = await getAccessSummary(auth.userId);

  res.json({
    data: {
      user: {
        id: auth.userId,
        email: auth.email,
        displayName: auth.displayName,
      },
      access,
    },
  });
});

authRouter.get('/sessions', requireAuth, async (req, res) => {
  res.json({ data: await listSessions(req.auth!.userId, req.auth!.sessionId) });
});

authRouter.delete('/sessions/:sessionId', requireAuth, async (req, res) => {
  const sessionId = requireRouteParam(req, 'sessionId');
  await revokeOwnSession(req.auth!.userId, sessionId, requestMetadata(req));
  if (sessionId === req.auth!.sessionId) {
    res.clearCookie(env.SESSION_COOKIE_NAME, cookieOptions());
  }
  res.status(204).end();
});

authRouter.post('/sessions/revoke-others', requireAuth, async (req, res) => {
  const count = await revokeOtherSessions(
    req.auth!.userId,
    req.auth!.sessionId,
    requestMetadata(req)
  );
  res.json({ data: { revoked: count } });
});

authRouter.post('/password/change', requireAuth, async (req, res) => {
  const input = changePasswordSchema.parse(req.body);
  await changePassword(
    req.auth!.userId,
    input.currentPassword,
    input.newPassword,
    req.auth!.sessionId,
    requestMetadata(req)
  );
  res.status(204).end();
});

authRouter.post('/password/reset/request', passwordResetRateLimiter, async (req, res) => {
  const input = requestPasswordResetSchema.parse(req.body);
  await requestPasswordReset(input.email, requestMetadata(req));
  res.status(202).json({ data: { accepted: true } });
});

authRouter.post('/password/reset', passwordResetRateLimiter, async (req, res) => {
  const input = resetPasswordSchema.parse(req.body);
  await resetPassword(input.token, input.newPassword, requestMetadata(req));
  res.status(204).end();
});

const passwordInput=z.object({password:z.string().min(1).max(200)});
const otpInput=z.string().trim().regex(/^(?:\d{6}|[a-fA-F0-9]{32})$/);
authRouter.get('/mfa',requireAuth,async(req,res)=>{res.json({data:await mfaStatus(req.auth!.userId,readTrusted(req))});});
authRouter.post('/mfa/setup',requireAuth,loginRateLimiter,async(req,res)=>{const input=passwordInput.parse(req.body);res.json({data:await beginEnrollment(req.auth!.userId,input.password)});});
authRouter.post('/mfa/confirm',requireAuth,loginRateLimiter,async(req,res)=>{
 const input=passwordInput.extend({setupToken:z.string().min(30).max(1024),otp:z.string().regex(/^\d{6}$/)}).parse(req.body);
 const data=await finishEnrollment(req.auth!.userId,input.password,input.setupToken,input.otp);
 res.clearCookie(env.SESSION_COOKIE_NAME,cookieOptions());res.clearCookie(trustedCookie,trustedOptions);res.json({data});
});
authRouter.post('/mfa/disable',requireAuth,loginRateLimiter,async(req,res)=>{
 const input=passwordInput.extend({otp:otpInput}).parse(req.body);await disableMfa(req.auth!.userId,input.password,input.otp);
 res.clearCookie(env.SESSION_COOKIE_NAME,cookieOptions());res.clearCookie(trustedCookie,trustedOptions);res.status(204).end();
});
authRouter.delete('/mfa/devices/:deviceId',requireAuth,async(req,res)=>{const id=z.string().uuid().parse(requireRouteParam(req,'deviceId'));await revokeTrusted(req.auth!.userId,id);res.status(204).end();});
authRouter.delete('/mfa/devices',requireAuth,async(req,res)=>{await revokeTrusted(req.auth!.userId);res.clearCookie(trustedCookie,trustedOptions);res.status(204).end();});
