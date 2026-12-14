import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import type {PoolClient} from 'pg';
import {pool} from '../../db/pool.js';
import {HttpError} from '../../lib/http-error.js';
import {verifyPassword} from './password.js';

export type MfaInput={otp?:string; trustedToken?:string; rememberDevice?:boolean; deviceName?:string};
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes:Buffer):string{
 let out='', bits=0, n=0;
 for(const byte of bytes){n=(n<<8)|byte;bits+=8;while(bits>=5){bits-=5;out+=alphabet[(n>>bits)&31];}n&=(1<<bits)-1;}
 if(bits)out+=alphabet[(n<<(5-bits))&31];
 return out;
}
export function totp(secret:Buffer,step:number):string{
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));
 const digest=createHmac('sha1',secret).update(counter).digest();const offset=digest[digest.length-1]!&15;
 return String((digest.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
export function matchingStep(secret:Buffer,code:string,now=Date.now()):number|null{
 if(!/^\d{6}$/.test(code))return null;
 const current=Math.floor(now/30000);
 for(const step of [current,current-1,current+1])if(step>=0&&timingSafeEqual(Buffer.from(totp(secret,step)),Buffer.from(code)))return step;
 return null;
}
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const key=()=>{const value=process.env.PIONEER_MFA_KEY;return value&&/^[0-9a-fA-F]{64}$/.test(value)?Buffer.from(value,'hex'):null;};
export const enrollmentAvailable=()=>Boolean(key())&&process.env.PIONEER_MFA_ENROLLMENT==='true';
function encryptionKey(){const k=key();if(!k)throw new HttpError(503,'MFA_UNAVAILABLE','Authenticator verification is temporarily unavailable.');return k;}
function seal(value:Buffer,aad:string):string{
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',encryptionKey(),iv);cipher.setAAD(Buffer.from(aad));
 const encrypted=Buffer.concat([cipher.update(value),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64url');
}
function open(value:string,aad:string):Buffer{
 const raw=Buffer.from(value,'base64url');if(raw.length<29)throw new Error('Invalid encrypted record');
 const cipher=createDecipheriv('aes-256-gcm',encryptionKey(),raw.subarray(0,12));cipher.setAAD(Buffer.from(aad));cipher.setAuthTag(raw.subarray(12,28));
 return Buffer.concat([cipher.update(raw.subarray(28)),cipher.final()]);
}
const invalid=()=>new HttpError(401,'MFA_INVALID','Invalid or already-used verification code.');
type MfaRow={secret_ciphertext:string;last_step:string};
async function readMfa(client:PoolClient,userId:string){return (await client.query<MfaRow>('SELECT secret_ciphertext,last_step FROM user_mfa WHERE user_id=$1 FOR UPDATE',[userId])).rows[0];}
async function useCode(client:PoolClient,userId:string,row:MfaRow,code:string):Promise<'totp'|'recovery'>{
 if(/^[a-fA-F0-9]{32}$/.test(code)){
  const removed=await client.query('DELETE FROM user_mfa_recovery WHERE user_id=$1 AND code_hash=$2 RETURNING code_hash',[userId,hash(code.toLowerCase())]);
  if(removed.rowCount===1)return 'recovery';throw invalid();
 }
 const secret=open(row.secret_ciphertext,'mfa:'+userId);
 try{
  const step=matchingStep(secret,code);
  if(step===null||step<=Number(row.last_step))throw invalid();
  await client.query('UPDATE user_mfa SET last_step=$2 WHERE user_id=$1',[userId,step]);return 'totp';
 }finally{secret.fill(0);}
}
export async function enforceMfa(client:PoolClient,userId:string,input:MfaInput={},audience: 'web'|'admin_mobile'|false=false){
 const row=await readMfa(client,userId);
 if(!row)return null;
 // Missing deployment key must never silently disable enrolled MFA.
 encryptionKey();
 if(audience&&!input.otp&&input.trustedToken&&/^[A-Za-z0-9_-]{43}$/.test(input.trustedToken)){
  const used=await client.query('UPDATE user_trusted_devices SET last_used_at=now() WHERE user_id=$1 AND token_hash=$2 AND audience=$3 AND expires_at>now() RETURNING id',[userId,hash(input.trustedToken),audience]);
  if(used.rowCount===1)return null;
 }
 if(!input.otp)throw new HttpError(401,'MFA_REQUIRED','Enter the code from Pioneer Authenticator or a recovery code.');
 const method=await useCode(client,userId,row,input.otp);
 if(method!=='totp'||!audience||!input.rememberDevice)return null;
 const token=randomBytes(32).toString('base64url');
 const expiresAt=new Date(Date.now()+30*86400000);
 await client.query('DELETE FROM user_trusted_devices WHERE user_id=$1 AND expires_at<=now()',[userId]);
 await client.query('DELETE FROM user_trusted_devices WHERE user_id=$1 AND id IN (SELECT id FROM user_trusted_devices WHERE user_id=$1 ORDER BY last_used_at DESC OFFSET 9)',[userId]);
 const inserted=await client.query<{id:string}>('INSERT INTO user_trusted_devices(user_id,token_hash,name,expires_at,audience) VALUES($1,$2,$3,$4,$5) RETURNING id',[userId,hash(token),input.deviceName?.trim()||(audience==='admin_mobile'?'Pioneer Admin Android':'Remembered browser'),expiresAt,audience]);
 const id=inserted.rows[0]!.id;
 return {id,token,expiresAt};
}
async function lockedUser(client:PoolClient,userId:string,password:string){
 const user=(await client.query<{password_hash:string;email:string;status:string}>('SELECT password_hash,email,status FROM users WHERE id=$1 FOR UPDATE',[userId])).rows[0];
 if(!user?.password_hash||user.status!=='active'||!await verifyPassword(password,user.password_hash))throw new HttpError(401,'CURRENT_PASSWORD_INVALID','The current password is incorrect.');
 return user;
}
async function transaction<T>(work:(client:PoolClient)=>Promise<T>):Promise<T>{
 const client=await pool.connect();try{await client.query('BEGIN');const result=await work(client);await client.query('COMMIT');return result;}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
function requireEnrollment(){if(!enrollmentAvailable())throw new HttpError(503,'MFA_ENROLLMENT_DISABLED','Authenticator enrollment is not available yet.');}
export async function beginEnrollment(userId:string,password:string){
 requireEnrollment();
 return transaction(async client=>{
  const user=await lockedUser(client,userId,password);
  if(await readMfa(client,userId))throw new HttpError(409,'MFA_ALREADY_ENABLED','Authenticator is already enabled.');
  const secret=randomBytes(20);
  try{
   const expiresAt=Date.now()+10*60000;
   const setupToken=seal(Buffer.from(JSON.stringify({secret:secret.toString('hex'),expiresAt})),'setup:'+userId+':'+hash(user.password_hash));
   const setupKey=base32(secret);
   return {setupKey,setupToken,expiresAt:new Date(expiresAt),uri:'otpauth://totp/'+encodeURIComponent('Pioneer:'+user.email)+'?secret='+setupKey+'&issuer=Pioneer&algorithm=SHA1&digits=6&period=30'};
  }finally{secret.fill(0);}
 });
}
export async function finishEnrollment(userId:string,password:string,setupToken:string,otp:string){
 requireEnrollment();
 return transaction(async client=>{
  const user=await lockedUser(client,userId,password);
  if(await readMfa(client,userId))throw new HttpError(409,'MFA_ALREADY_ENABLED','Authenticator is already enabled.');
  let data:{secret:string;expiresAt:number};try{data=JSON.parse(open(setupToken,'setup:'+userId+':'+hash(user.password_hash)).toString());}catch{throw new HttpError(400,'MFA_SETUP_EXPIRED','Start a new authenticator setup.');}
  if(!/^[a-f0-9]{40}$/.test(data.secret)||!Number.isFinite(data.expiresAt)||data.expiresAt<=Date.now())throw new HttpError(400,'MFA_SETUP_EXPIRED','Start a new authenticator setup.');
  const secret=Buffer.from(data.secret,'hex');
  try{
   const step=matchingStep(secret,otp);if(step===null)throw invalid();
   await client.query('INSERT INTO user_mfa(user_id,secret_ciphertext,last_step) VALUES($1,$2,$3)',[userId,seal(secret,'mfa:'+userId),step]);
   const recoveryCodes=Array.from({length:10},()=>randomBytes(16).toString('hex'));
   for(const code of recoveryCodes)await client.query('INSERT INTO user_mfa_recovery(user_id,code_hash) VALUES($1,$2)',[userId,hash(code)]);
   await client.query('UPDATE user_sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE user_id=$1',[userId]);
   await client.query("INSERT INTO audit_log(actor_user_id,action,resource_type,resource_id) VALUES($1,'auth.mfa.enabled','user',$1)",[userId]);
   return {recoveryCodes};
  }finally{secret.fill(0);}
 });
}
export async function disableMfa(userId:string,password:string,otp:string){
 return transaction(async client=>{
  await lockedUser(client,userId,password);const row=await readMfa(client,userId);
  if(!row)throw new HttpError(409,'MFA_NOT_ENABLED','Authenticator is not enabled.');
  await useCode(client,userId,row,otp);
  await client.query('DELETE FROM user_mfa WHERE user_id=$1',[userId]);
  await client.query('UPDATE user_sessions SET revoked_at=COALESCE(revoked_at,now()) WHERE user_id=$1',[userId]);
  await client.query("INSERT INTO audit_log(actor_user_id,action,resource_type,resource_id) VALUES($1,'auth.mfa.disabled','user',$1)",[userId]);
 });
}
export async function mfaStatus(userId:string,trustedToken?:string){
 const mfa=await pool.query('SELECT 1 FROM user_mfa WHERE user_id=$1',[userId]);
 const devices=await pool.query('SELECT id,name,audience,created_at AS "createdAt",last_used_at AS "lastUsedAt",expires_at AS "expiresAt",token_hash=$2 AS current FROM user_trusted_devices WHERE user_id=$1 AND expires_at>now() ORDER BY last_used_at DESC',[userId,hash(trustedToken||'')]);
 return {enabled:mfa.rowCount===1,enrollmentAvailable:enrollmentAvailable(),devices:devices.rows};
}
export async function revokeTrusted(userId:string,id?:string){
 if(id)await pool.query('DELETE FROM user_trusted_devices WHERE user_id=$1 AND id=$2',[userId,id]);
 else await pool.query('DELETE FROM user_trusted_devices WHERE user_id=$1',[userId]);
}
