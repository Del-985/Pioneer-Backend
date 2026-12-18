import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {HttpError} from '../../lib/http-error.js';
import {verifyPassword} from '../auth/password.js';
import {enforceMfa} from '../auth/mfa.service.js';

export const unavailable=(message:string)=>new HttpError(409,'ONBOARDING_REVIEW',message);
export const todayLocal=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'}).format(new Date());
export const sha256=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex');
export function vaultKey(){
 const key=process.env.PIONEER_PERSONNEL_KEY;
 if(!key||!/^[a-f0-9]{64}$/i.test(key))throw new HttpError(503,'PERSONNEL_KEY_UNAVAILABLE','Secure personnel storage is unavailable. Contact the owner.');
 return Buffer.from(key,'hex');
}
export function sealRecord(data:Buffer,aad:string){
 const iv=randomBytes(12),key=vaultKey();
 try{
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(aad));
  const body=Buffer.concat([cipher.update(data),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),body]);
 }finally{key.fill(0);}
}
export function openRecord(data:Buffer,aad:string){
 const key=vaultKey();
 try{
  const decipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
  decipher.setAuthTag(data.subarray(12,28));decipher.setAAD(Buffer.from(aad));
  return Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]);
 }catch{throw unavailable('The personnel record failed its integrity check. Restore the correct key and backup.');}
 finally{key.fill(0);}
}
export type Employment={id:string;unit:string;cycle:string;user_id:string|null;status:string;hire:string|null;separated:string|null;employer:string;entity:string;display_name:string;payroll_person_id:string;rate:string|null};
export type RecordRow={id:string;unit_id:string;employee_id:string;cycle:string;recorded_by:string;kind:string;previous_id:string|null;recorded_at:Date;sealed:Buffer;digest:string};
export const binding=(r:Pick<RecordRow,'id'|'unit_id'|'employee_id'|'cycle'|'recorded_by'|'kind'|'previous_id'>)=>JSON.stringify(['personnel-v1',r.unit_id,r.employee_id,r.cycle,r.id,r.recorded_by,r.kind,r.previous_id]);
export async function auditAccess(c:PoolClient,actor:string,employee:string,action:string,record:string|null=null){
 await c.query('INSERT INTO personnel_access(employee_id,actor,action,record_id) VALUES($1,$2,$3,$4)',[employee,actor,action,record]);
}
export async function reauth(c:PoolClient,user:string,password:string,otp:string,admin:boolean){
 const u=(await c.query("SELECT password_hash FROM users WHERE id=$1 AND status='active' FOR UPDATE",[user])).rows[0];
 if(!u?.password_hash||!await verifyPassword(password,u.password_hash))throw new HttpError(403,'IDENTITY_REAUTH','Verify your current password.');
 if(admin&&(!/^\d{6}$/.test(otp)||!(await c.query('SELECT 1 FROM user_mfa WHERE user_id=$1 FOR UPDATE',[user])).rowCount))
  throw new HttpError(403,'PERSONNEL_MFA_REQUIRED','Use a fresh six-digit code from an enrolled authenticator.');
 await enforceMfa(c,user,{otp},false);
}
export async function append(c:PoolClient,actor:string,e:Employment,kind:string,content:object){
 const prior=(await c.query('SELECT id FROM personnel_records WHERE employee_id=$1 AND cycle=$2 AND kind=$3 ORDER BY recorded_at DESC LIMIT 1',[e.id,e.cycle,kind])).rows[0]?.id??null;
 const id=randomUUID(),aad=binding({id,unit_id:e.unit,employee_id:e.id,cycle:e.cycle,recorded_by:actor,kind,previous_id:prior});
 const raw=Buffer.from(JSON.stringify(content));
 try{
  const data=sealRecord(raw,aad);
  await c.query('INSERT INTO personnel_records(id,unit_id,employee_id,cycle,kind,recorded_by,previous_id,sealed,digest) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id,e.unit,e.id,e.cycle,kind,actor,prior,data,sha256(data)]);
  await auditAccess(c,actor,e.id,'create.'+kind,id);
  return id;
 }finally{raw.fill(0);}
}
export function decryptRow(r:RecordRow){
 if(sha256(r.sealed)!==r.digest)throw unavailable('Record checksum mismatch. Review protected storage.');
 const plain=openRecord(r.sealed,binding(r));try{return JSON.parse(plain.toString('utf8'));}finally{plain.fill(0);}
}
export async function readRecord(c:PoolClient,actor:string,e:Employment,id:string,action='review'){
 const r=(await c.query<RecordRow>('SELECT * FROM personnel_records WHERE employee_id=$1 AND unit_id=$2 AND id=$3',[e.id,e.unit,id])).rows[0];
 if(!r)throw new HttpError(404,'PERSONNEL_RECORD_MISSING','That record is unavailable.');
 await auditAccess(c,actor,e.id,action+'.'+r.kind,r.id);
 return {id:r.id,kind:r.kind,cycle:r.cycle,actor:r.recorded_by,at:r.recorded_at,value:decryptRow(r)};
}
export async function latest(c:PoolClient,actor:string,e:Employment,kind:string,action='review'){
 const r=(await c.query('SELECT id FROM personnel_records WHERE employee_id=$1 AND unit_id=$2 AND cycle=$3 AND kind=$4 ORDER BY recorded_at DESC LIMIT 1',[e.id,e.unit,e.cycle,kind])).rows[0];
 return r?readRecord(c,actor,e,r.id,action):null;
}
