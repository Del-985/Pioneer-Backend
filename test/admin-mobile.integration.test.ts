import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {totp} from '../src/modules/auth/mfa.service.js';
import test,{after} from 'node:test';
import type {AddressInfo} from 'node:net';
import {app} from '../src/app.js';
import {pool} from '../src/db/pool.js';
import {hashPassword} from '../src/modules/auth/password.js';
import {createSession,authenticateSessionToken} from '../src/modules/auth/auth.service.js';
import {env} from '../src/config/env.js';

const ids={entity:randomUUID(),unit:randomUUID(),other:randomUUID(),manager:randomUUID(),worker:randomUUID()};
const originalFlag=process.env.ADMIN_MOBILE_ENABLED;
const slug='mobile-test-'+ids.unit.slice(0,8),password='CI-only-mobile-test-password!';
const email=(role:string)=>slug+'-'+role+'@example.test';
let server:ReturnType<typeof app.listen>|null=null;
after(async()=>{
 if(originalFlag===undefined)delete process.env.ADMIN_MOBILE_ENABLED;else process.env.ADMIN_MOBILE_ENABLED=originalFlag;
 if(server)await new Promise<void>((resolve,reject)=>server!.close(e=>e?reject(e):resolve()));
 try{
  await pool.query('DELETE FROM user_sessions WHERE user_id=ANY($1::uuid[])',[[ids.manager,ids.worker]]);
  await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[ids.manager,ids.worker]]);
  await pool.query('DELETE FROM business_units WHERE id=ANY($1::uuid[])',[[ids.unit,ids.other]]);
  await pool.query('DELETE FROM legal_entities WHERE id=$1',[ids.entity]);
 }finally{await pool.end();}
});
test('mobile session isolation, admin eligibility, company scope, revocation and opt-in flag',async()=>{
 await pool.query("INSERT INTO legal_entities(id,legal_name,display_name,slug) VALUES($1,'Mobile Test','Mobile Test',$2)",[ids.entity,slug]);
 await pool.query("INSERT INTO business_units(id,legal_entity_id,name,slug) VALUES($1,$3,'Mobile Test A',$4),($2,$3,'Mobile Test B',$5)",[ids.unit,ids.other,ids.entity,slug+'-a',slug+'-b']);
 const pw=await hashPassword(password);
 await pool.query("INSERT INTO users(id,email,display_name,password_hash) VALUES($1,$3,'Mobile Test Manager',$5),($2,$4,'Mobile Test Worker',$5)",[ids.manager,ids.worker,email('manager'),email('worker'),pw]);
 await pool.query("INSERT INTO user_role_assignments(user_id,role_id,business_unit_id) SELECT $1,id,$2 FROM roles WHERE key='business_admin'",[ids.manager,ids.unit]);
 await pool.query("INSERT INTO user_role_assignments(user_id,role_id,business_unit_id) SELECT $1,id,$2 FROM roles WHERE key='employee'",[ids.worker,ids.unit]);
 server=app.listen(0,'127.0.0.1');
 await new Promise<void>((resolve,reject)=>{if(server!.listening)return resolve();server!.once('listening',resolve);server!.once('error',reject);});
 const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const call=(path:string,options:RequestInit={})=>fetch(base+path,{...options,headers:{'x-forwarded-for':'192.0.2.44',...options.headers}});
 const mobile='/api/admin-mobile',meta={ipAddress:null,userAgent:null};
 const sign=(role:string,extra:Record<string,string>={})=>call(mobile+'/session/login',{method:'POST',headers:{'content-type':'application/json',...extra},body:JSON.stringify({email:email(role),password})});
 delete process.env.ADMIN_MOBILE_ENABLED;
 assert.equal((await sign('manager')).status,503);
 process.env.ADMIN_MOBILE_ENABLED='true';
 assert.equal((await sign('worker')).status,403);
 assert.equal((await sign('manager',{origin:'http://localhost:5173'})).status,403);
 const logged=await sign('manager');assert.equal(logged.status,200);
 assert.equal(logged.headers.get('set-cookie'),null);
 assert.equal(logged.headers.get('cache-control'),'private, no-store');
 const {token}=((await logged.json()) as {data:{token:string}}).data;
 assert.match(token,/^[A-Za-z0-9_-]{43}$/);
 let headers={authorization:'Bearer '+token};
 assert.equal((await call(mobile+'/me',{headers})).status,200);
 assert.equal((await call('/api/auth/me',{headers})).status,401);
 assert.equal((await call('/api/auth/me',{headers:{cookie:env.SESSION_COOKIE_NAME+'='+token}})).status,401);
 assert.equal((await call('/api/scout/me',{headers})).status,401);
 await assert.rejects(authenticateSessionToken(token,'web'));
 await assert.rejects(authenticateSessionToken(token,'scout'));
 const web=await createSession(email('manager'),password,meta,4,'web');
 const scout=await createSession(email('manager'),password,meta,4,'scout');
 for(const other of [web.token,scout.token])assert.equal((await call(mobile+'/me',{headers:{authorization:'Bearer '+other}})).status,401);
 assert.equal((await call(mobile+'/me',{headers:{...headers,cookie:'irrelevant=1'}})).status,403);
 assert.equal((await call(mobile+'/business-units/'+ids.unit+'/customers',{headers})).status,200);
 assert.equal((await call(mobile+'/business-units/'+ids.other+'/customers',{headers})).status,403);
 assert.equal((await call(mobile+'/business-units/'+ids.unit+'/payroll/runs/'+randomUUID()+'/transfer',{method:'POST',headers:{...headers,'content-type':'application/json'},body:'{}'})).status,403);
 // Native MFA uses the existing enrollment service and invalidates all sessions.
 const originalMfaFlag=process.env.PIONEER_MFA_ENROLLMENT,originalMfaKey=process.env.PIONEER_MFA_KEY;
 try{
  delete process.env.PIONEER_MFA_ENROLLMENT;
  const status=await call(mobile+'/account/mfa',{headers});
  assert.equal(status.status,200);assert.equal(status.headers.get('cache-control'),'private, no-store');
  assert.equal((await status.json() as {data:{enrollmentAvailable:boolean}}).data.enrollmentAvailable,false);
  const post=(path:string,body:Record<string,string>)=>call(mobile+'/account/mfa'+path,{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post('/setup',{password})).status,503);
  assert.equal((await call(mobile+'/account/mfa')).status,401);
  assert.equal((await call(mobile+'/account/mfa',{headers:{authorization:'Bearer '+web.token}})).status,401);
  process.env.PIONEER_MFA_KEY=randomBytes(32).toString('hex');
  process.env.PIONEER_MFA_ENROLLMENT='true';
  const setup=await post('/setup',{password});assert.equal(setup.status,200);
  const {setupKey,setupToken}=((await setup.json()) as {data:{setupKey:string;setupToken:string}}).data;
  assert.match(setupKey,/^[A-Z2-7]{32}$/);
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',bytes:number[]=[];let bits=0,v=0;
  for(const c of setupKey){v=(v<<5)|alphabet.indexOf(c);bits+=5;if(bits>=8){bits-=8;bytes.push(v>>bits);v&=(1<<bits)-1;}}
  const confirm=await post('/confirm',{password,setupToken,otp:totp(Buffer.from(bytes),Math.floor(Date.now()/30000))});
  assert.equal(confirm.status,200);assert.equal(confirm.headers.get('set-cookie'),null);
  const {recoveryCodes}=((await confirm.json()) as {data:{recoveryCodes:string[]}}).data;
  assert.equal(recoveryCodes.length,10);assert.equal(new Set(recoveryCodes).size,10);
  assert.equal((await call(mobile+'/me',{headers})).status,401);
  await assert.rejects(authenticateSessionToken(web.token,'web'));
  await assert.rejects(authenticateSessionToken(scout.token,'scout'));
  const recovery=await call(mobile+'/session/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:email('manager'),password,otp:recoveryCodes[0],rememberDevice:true})});
  assert.equal(recovery.status,200);
  const recovered=((await recovery.json()) as {data:{token:string;trustedDevice?:unknown}}).data;
  assert.equal(recovered.trustedDevice,undefined);
  headers={authorization:'Bearer '+recovered.token};
  // Move the isolated fixture's replay watermark back one step; do not wait
  // for a wall-clock TOTP rollover in CI. Production never resets this value.
  const step=Math.floor(Date.now()/30000);
  await pool.query('UPDATE user_mfa SET last_step=$2 WHERE user_id=$1',[ids.manager,step-1]);
  const remember=await createSession(email('manager'),password,meta,4,'admin_mobile',{otp:totp(Buffer.from(bytes),step),rememberDevice:true});
  assert.ok(remember.trustedDevice);
  const device=remember.trustedDevice!;
  assert.equal((await pool.query('SELECT audience FROM user_trusted_devices WHERE id=$1',[device.id])).rows[0]?.audience,'admin_mobile');
  const trusted=await createSession(email('manager'),password,meta,4,'admin_mobile',{trustedToken:device.token});
  assert.equal(trusted.trustedDevice,null);
  await assert.rejects(createSession(email('manager'),password,meta,4,'web',{trustedToken:device.token}),{code:'MFA_REQUIRED'});
  await assert.rejects(createSession(email('manager'),password,meta,4,'scout',{trustedToken:device.token}),{code:'MFA_REQUIRED'});
  await assert.rejects(createSession(email('manager'),password+'wrong',meta,4,'admin_mobile',{trustedToken:device.token}),{code:'INVALID_CREDENTIALS'});
  await pool.query("UPDATE user_trusted_devices SET expires_at=now()-interval '1 second' WHERE id=$1",[device.id]);
  await assert.rejects(createSession(email('manager'),password,meta,4,'admin_mobile',{trustedToken:device.token}),{code:'MFA_REQUIRED'});
  await pool.query("UPDATE user_trusted_devices SET expires_at=now()+interval '1 day' WHERE id=$1",[device.id]);
  assert.equal((await call(mobile+'/account/mfa/devices/'+device.id,{method:'DELETE',headers})).status,204);
  await assert.rejects(createSession(email('manager'),password,meta,4,'admin_mobile',{trustedToken:device.token}),{code:'MFA_REQUIRED'});
  assert.equal((await call(mobile+'/account/mfa/devices',{method:'DELETE',headers})).status,204);
  assert.equal((await post('/disable',{password,otp:recoveryCodes[1]!})).status,204);
  assert.equal((await call(mobile+'/me',{headers})).status,401);
  const again=await sign('manager');assert.equal(again.status,200);
  headers={authorization:'Bearer '+((await again.json()) as {data:{token:string}}).data.token};
 }finally{
  if(originalMfaFlag===undefined)delete process.env.PIONEER_MFA_ENROLLMENT;else process.env.PIONEER_MFA_ENROLLMENT=originalMfaFlag;
  if(originalMfaKey===undefined)delete process.env.PIONEER_MFA_KEY;else process.env.PIONEER_MFA_KEY=originalMfaKey;
 }
 await pool.query('DELETE FROM user_role_assignments WHERE user_id=$1',[ids.manager]);
 assert.equal((await call(mobile+'/me',{headers})).status,403);
 assert.equal((await call(mobile+'/session/logout',{method:'POST',headers})).status,204);
 assert.equal((await call(mobile+'/me',{headers})).status,401);
});
