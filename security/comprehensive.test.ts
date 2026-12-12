import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {randomUUID,randomBytes,createHash,scryptSync} from 'node:crypto';
import type {AddressInfo} from 'node:net';
import {app} from '../src/app.js';
import {pool} from '../src/db/pool.js';
import {env} from '../src/config/env.js';
import {hashPassword,passwordNeedsRehash} from '../src/modules/auth/password.js';
import {createSession,authenticateSessionToken} from '../src/modules/auth/auth.service.js';

if(process.env.NODE_ENV!=='test'||new URL(process.env.DATABASE_URL!).pathname!=='/pioneer_security_test'||new URL(process.env.DATABASE_URL!).hostname!=='localhost')throw Error('Isolated security database required');
const id=()=>randomUUID(), ids={entity:id(),a:id(),b:id(),manager:id(),employee:id(),other:id(),site:id(),cash:id(),expense:id(),customerA:id(),customerB:id(),accountA:id(),accountB:id()};
const slug='security-'+ids.a.slice(0,8), email=(role:string)=>slug+'-'+role+'@example.test', pw='CI-security-only-password-2026!', meta={ipAddress:null,userAgent:null};
const salt=randomBytes(16), legacy=['scrypt',16384,8,1,salt.toString('base64url'),scryptSync(pw,salt,64,{N:16384,r:8,p:1}).toString('base64url')].join('$');
let server:ReturnType<typeof app.listen>;
after(async()=>{if(server)await new Promise<void>(resolve=>server.close(()=>resolve()));await pool.end();});
test('isolated authenticated adversarial assessment',async t=>{
 await pool.query("INSERT INTO legal_entities(id,legal_name,display_name,slug) VALUES($1,'Security test','Security test',$2)",[ids.entity,slug]);
 await pool.query("INSERT INTO business_units(id,legal_entity_id,name,slug) VALUES($1,$3,'Security A',$4),($2,$3,'Security B',$5)",[ids.a,ids.b,ids.entity,slug+'-a',slug+'-b']);
 const hash=await hashPassword(pw);
 for(const [u,role,unit,h] of [[ids.manager,'business_admin',ids.a,legacy],[ids.employee,'employee',ids.a,hash],[ids.other,'business_admin',ids.b,hash]]){
  await pool.query("INSERT INTO users(id,email,display_name,password_hash) VALUES($1,$2,'Synthetic security user',$3)",[u,email(u),h]);
  await pool.query("INSERT INTO user_role_assignments(user_id,role_id,business_unit_id) SELECT $1,id,$2 FROM roles WHERE key=$3",[u,unit,role]);
 }
 await pool.query("INSERT INTO sites(id,key,name,scope,business_unit_id) VALUES($1,$2,'Synthetic site','business_unit',$3)",[ids.site,slug,ids.a]);
 await pool.query("INSERT INTO ledger_accounts(id,legal_entity_id,code,name,account_type) VALUES($1,$3,'1000','Security cash','asset'),($2,$3,'5000','Security expense','expense')",[ids.cash,ids.expense,ids.entity]);
 for(const [customer,account] of [[ids.customerA,ids.accountA],[ids.customerB,ids.accountB]]){
  await pool.query("INSERT INTO customers(id,business_unit_id,display_name,email) VALUES($1,$2,'Synthetic customer',$3)",[customer,ids.a,email(customer)]);
  await pool.query("INSERT INTO customer_portal_accounts(id,business_unit_id,customer_id,site_id,email,password_hash) VALUES($1,$2,$3,$4,$5,$6)",[account,ids.a,customer,ids.site,email(customer),hash]);
 }
 server=app.listen(0,'127.0.0.1'); await new Promise<void>((resolve,reject)=>{if(server.listening)resolve();else{server.once('listening',resolve);server.once('error',reject);}});
 const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
 const call=(path:string,options:RequestInit={})=>fetch(base+path,{...options,headers:{'x-forwarded-for':'192.0.2.77',...options.headers}});
 const manager=await createSession(email(ids.manager),pw,meta), worker=await createSession(email(ids.employee),pw,meta), other=await createSession(email(ids.other),pw,meta);
 const staff=(token:string)=>({cookie:env.SESSION_COOKIE_NAME+'='+token});
 const m=staff(manager.token), w=staff(worker.token);
 const post=(path:string,headers:Record<string,string>,body:unknown,method='POST')=>call(path,{method,headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body)});
 const customerLogin=async(customer:string)=>{const r=await post('/api/customer/auth/login',{}, {email:email(customer),password:pw,siteKey:slug});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie')!.split(';')[0]!;return {cookie};};
 const c1=await customerLogin(ids.customerA),c2=await customerLogin(ids.customerB);
 const q=(unit:string)=>'?businessUnitId='+unit;
 const denied=(status:number)=>assert.ok([401,403,404].includes(status),'expected denied, got '+status);
 const check=async(name:string,fn:()=>Promise<void>)=>{await t.test(name,fn);};
 await check('legacy hash automatically upgraded',async()=>{const r=await pool.query('SELECT password_hash FROM users WHERE id=$1',[ids.manager]);assert.equal(passwordNeedsRehash(r.rows[0].password_hash),false);assert.match(r.rows[0].password_hash,/^scrypt\$131072\$/);});
 await check('authenticated own-business positive control',async()=>{assert.equal((await call('/api/bookkeeping/accounts'+q(ids.a),{headers:m})).status,200);});
 await check('cross-business account reads denied',async()=>{denied((await call('/api/bookkeeping/accounts'+q(ids.b),{headers:m})).status);});
 await check('employee cannot read bookkeeping or admin records',async()=>{denied((await call('/api/bookkeeping/accounts'+q(ids.a),{headers:w})).status);const list=await call('/api/admin/users',{headers:w});if(list.status===200){const json=await list.json() as any;assert.deepEqual(json.data,[],'Employee must not receive other user records');}else denied(list.status);});
 await check('other user session cannot be revoked by scoped manager',async()=>{const a=await authenticateSessionToken(other.token);denied((await call('/api/auth/sessions/'+a.sessionId,{method:'DELETE',headers:m})).status);await authenticateSessionToken(other.token);});
 await check('cross-business financial creation denied; no record created',async()=>{const body={type:'expense',businessUnitId:ids.b,transactionDate:'2026-12-10',description:slug,amountCents:100,expenseAccountId:ids.expense,paymentAccountId:ids.cash};denied((await post('/api/bookkeeping/transactions',m,body)).status);const r=await pool.query('SELECT count(*)::int AS n FROM expenses WHERE business_unit_id=$1 AND description=$2',[ids.b,slug]);assert.equal(r.rows[0].n,0);});
 await check('negative amount and invalid account identifier rejected',async()=>{const body={type:'expense',businessUnitId:ids.a,transactionDate:'2026-12-10',description:slug,amountCents:-1,expenseAccountId:ids.expense,paymentAccountId:ids.cash};assert.equal((await post('/api/bookkeeping/transactions',m,body)).status,400);assert.equal((await call('/api/bookkeeping/accounts'+q('invalid-id'),{headers:m})).status,400);});
 await check('untrusted browser mutation blocked before state change',async()=>{assert.equal((await post('/api/auth/logout',{...m,origin:'https://security-test.invalid'},{})).status,403);await authenticateSessionToken(manager.token);});
 await check('browser mutation without origin blocked',async()=>{assert.equal((await post('/api/auth/logout',{...m,'sec-fetch-site':'cross-site'},{})).status,403);await authenticateSessionToken(manager.token);});
 await check('customer cannot access staff endpoints; staff cannot access customer endpoints',async()=>{denied((await call('/api/admin/users',{headers:c1})).status);denied((await call('/api/customer/profile',{headers:m})).status);});
 await check('customer cannot edit or delete another customer property',async()=>{const p=await post('/api/customer/properties',c2,{addressLine1:'1 Synthetic Road',city:'Test',state:'OH',postalCode:'00000'});assert.equal(p.status,201);const body=await p.json() as any;const prop=body.data.id;denied((await post('/api/customer/properties/'+prop,c1,{label:'unauthorized'},'PATCH')).status);denied((await call('/api/customer/properties/'+prop,{method:'DELETE',headers:c1})).status);});
 await check('unverified customer registration denied',async()=>{const input={displayName:'Synthetic',email:email('new'),phone:'4195550100',password:pw,siteKey:slug,verificationCode:'a'.repeat(32)};assert.equal((await post('/api/customer/auth/register',{},input)).status,400);const r=await pool.query('SELECT count(*)::int AS n FROM customer_portal_accounts WHERE email=$1',[input.email]);assert.equal(r.rows[0].n,0);});
 await check('registration code expires, consumes once and cannot be replayed',async()=>{const token=randomBytes(16).toString('hex'), digest=createHash('sha256').update(token).digest('hex'),target=email('verified');const input={displayName:'Synthetic',email:target,phone:'4195550100',password:pw,siteKey:slug,verificationCode:token};await pool.query("INSERT INTO customer_registration_codes(site_id,email,token_hash,expires_at) VALUES($1,$2,$3,now()-interval '1 minute')",[ids.site,target,digest]);assert.equal((await post('/api/customer/auth/register',{},input)).status,400);await pool.query("UPDATE customer_registration_codes SET expires_at=now()+interval '10 minutes' WHERE site_id=$1 AND email=$2",[ids.site,target]);assert.equal((await post('/api/customer/auth/register',{},input)).status,201);assert.equal((await post('/api/customer/auth/register',{},input)).status,400);});
 await check('customer email change requires ownership verification',async()=>{const r=await post('/api/customer/profile',c1,{email:email('unverified-change')},'PATCH');assert.ok([400,403,409,422].includes(r.status),'Unverified email change accepted: '+r.status);});
 await check('idempotency cache must respect removed financial permission',async()=>{
  const body={type:'expense',businessUnitId:ids.a,transactionDate:'2026-12-10',description:slug+'-replay',amountCents:150,expenseAccountId:ids.expense,paymentAccountId:ids.cash};
  const headers={...m,'Idempotency-Key':randomUUID()};
  const first=await post('/api/bookkeeping/transactions',headers,body);assert.equal(first.status,201,'positive control transaction creation');
  const normalReplay=await post('/api/bookkeeping/transactions',headers,body);assert.equal(normalReplay.status,201);
  assert.equal(normalReplay.headers.get('idempotency-replayed'),'true');
  await pool.query('DELETE FROM user_role_assignments WHERE user_id=$1',[ids.manager]);
  try{denied((await post('/api/bookkeeping/transactions',headers,body)).status);}
  finally{await pool.query("INSERT INTO user_role_assignments(user_id,role_id,business_unit_id) SELECT $1,id,$2 FROM roles WHERE key='business_admin'",[ids.manager,ids.a]);}
 });
 await check('verified email change consumes account-bound proof and revokes other sessions',async()=>{const token=randomBytes(16).toString('hex'),digest=createHash('sha256').update(token).digest('hex'),target=email('verified-change');await pool.query("INSERT INTO customer_email_change_codes(account_id,email,token_hash,password_hash,expires_at) SELECT id,$2,$3,password_hash,now()+interval '10 minutes' FROM customer_portal_accounts WHERE id=$1",[ids.accountA,target,digest]);const other=await customerLogin(ids.customerA);assert.equal((await post('/api/customer/profile',c2,{email:target,emailVerificationCode:token},'PATCH')).status,400);assert.equal((await post('/api/customer/profile',c1,{email:target,emailVerificationCode:token},'PATCH')).status,200);denied((await call('/api/customer/profile',{headers:other})).status);const proof=await pool.query('SELECT count(*)::int AS n FROM customer_email_change_codes WHERE account_id=$1',[ids.accountA]);assert.equal(proof.rows[0].n,0);assert.equal((await post('/api/customer/profile',c1,{email:email('another-change'),emailVerificationCode:token},'PATCH')).status,400);});
 await check('database pagination preserves exact totals and does not return unbounded rows',async()=>{const a=await call('/api/bookkeeping/transactions'+q(ids.a)+'&sortBy=amount&sortDirection=asc&limit=1',{headers:m});assert.equal(a.status,200);const p=await a.json() as any;assert.ok(p.meta.total>=1);assert.equal(p.data.length,1);const z=await call('/api/bookkeeping/transactions'+q(ids.a)+'&sortBy=amount&sortDirection=asc&limit=1&offset=999',{headers:m});assert.equal(z.status,200);const empty=await z.json() as any;assert.equal(empty.data.length,0);assert.equal(empty.meta.total,p.meta.total);});
 await check('all staff audience tokens revoked by disable and reenable',async()=>{const tokens=[manager.token];for(const audience of ['employee','scout','admin_mobile'] as const){tokens.push((await createSession(email(ids.manager),pw,meta,1,audience)).token);}await pool.query("UPDATE users SET status='disabled' WHERE id=$1",[ids.manager]);await pool.query("UPDATE users SET status='active' WHERE id=$1",[ids.manager]);for(let i=0;i<tokens.length;i++)await assert.rejects(authenticateSessionToken(tokens[i]!,(['web','employee','scout','admin_mobile'] as const)[i]));});
 await check('customer account disable and reenable revokes original cookie',async()=>{await pool.query("UPDATE customer_portal_accounts SET status='disabled' WHERE id=$1",[ids.accountB]);await pool.query("UPDATE customer_portal_accounts SET status='active' WHERE id=$1",[ids.accountB]);denied((await call('/api/customer/profile',{headers:c2})).status);});
 await check('login rate limit enforces threshold on synthetic requests',async()=>{let last=0;for(let i=0;i<11;i++){last=(await call('/api/auth/login',{method:'POST',headers:{'x-forwarded-for':'192.0.2.155','content-type':'application/json'},body:JSON.stringify({email:email('nonexistent'),password:'wrong-password'})})).status;if(i<10)assert.equal(last,401);}assert.equal(last,429);});
});
