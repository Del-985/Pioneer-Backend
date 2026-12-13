import {Router} from 'express';
import {createHash,createPublicKey,timingSafeEqual,verify} from 'node:crypto';
import {z} from 'zod';
import {pool} from '../../db/pool.js';
import {HttpError} from '../../lib/http-error.js';
import {requireRouteParam} from '../../lib/route-param.js';
import {scoutUpdatePolicy} from './scout-update-policy.js';
export const scoutUpdateRouter=Router();
const digest=z.string().regex(/^[0-9a-f]{64}$/);
const seq=z.number().int().min(1).max(2147483647);
const manifestSchema=z.object({protocol:z.literal(1),platform:z.literal('android'),runtime:digest,sequence:seq,version:z.string().regex(/^\d+\.\d+\.\d+$/).max(32),sha256:digest,size:z.number().int().min(1).max(16777216)}).strict();
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
function publisher(header:string|undefined){
 if(scoutUpdatePolicy(process.env).publicationPaused)throw new HttpError(503,'SCOUT_UPDATES_DISABLED','Update publishing is paused.');
 const key=process.env.SCOUT_UPDATE_PUBLISH_TOKEN??'';
 if(key.length<32||!process.env.SCOUT_UPDATE_PUBLIC_KEY)throw new HttpError(503,'SCOUT_UPDATES_DISABLED','Update publishing is disabled.');
 const expected=Buffer.from('Bearer '+key),actual=Buffer.from(header??'');
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw new HttpError(404,'NOT_FOUND','Not found.');
}
function signed(manifest:string,signature:string){
 const key=process.env.SCOUT_UPDATE_PUBLIC_KEY;
 if(!key)throw new HttpError(503,'SCOUT_UPDATES_DISABLED','Update signing is not configured.');
 try{const publicKey=createPublicKey({key:Buffer.from(key,'base64'),format:'der',type:'spki'});if(publicKey.asymmetricKeyType!=='rsa'||(publicKey.asymmetricKeyDetails?.modulusLength??0)<3072||!verify('RSA-SHA256',Buffer.from(manifest),publicKey,Buffer.from(signature,'base64')))throw Error('signature');return manifestSchema.parse(JSON.parse(manifest));}catch{throw new HttpError(400,'INVALID_RELEASE','Invalid signed update manifest.');}
}
scoutUpdateRouter.use((_req,res,next)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');next();});
scoutUpdateRouter.get('/manifest/:runtime',async(req,res)=>{
 const runtime=digest.parse(requireRouteParam(req,'runtime'));
 const policy=scoutUpdatePolicy(process.env);
 if(policy.distributionPaused||!process.env.SCOUT_UPDATE_PUBLIC_KEY){res.status(204).end();return;}
 const r=await pool.query<{manifest:string;signature:string}>('SELECT manifest,signature FROM scout_update_releases WHERE runtime=$1',[runtime]);
 if(!r.rows[0]){res.status(204).end();return;}
 const m=signed(r.rows[0].manifest,r.rows[0].signature);
 if(policy.revoked(m.sha256)){res.status(204).end();return;}
 res.json(r.rows[0]);
});
scoutUpdateRouter.get('/bundle/:sha',async(req,res)=>{
 const sha=digest.parse(requireRouteParam(req,'sha')),policy=scoutUpdatePolicy(process.env);
 if(policy.distributionPaused||policy.revoked(sha))throw new HttpError(404,'NOT_FOUND','Bundle not found.');
 const r=await pool.query<{content:Buffer}>('SELECT content FROM scout_update_bundles WHERE sha256=$1',[sha]);
 if(!r.rows[0])throw new HttpError(404,'NOT_FOUND','Bundle not found.');
 res.type('application/octet-stream').send(r.rows[0].content);
});
scoutUpdateRouter.put('/staging/:sha/:part',async(req,res)=>{
 publisher(req.get('authorization'));
 const sha=digest.parse(requireRouteParam(req,'sha')),part=z.coerce.number().int().min(0).max(63).parse(requireRouteParam(req,'part'));
 if(scoutUpdatePolicy(process.env).revoked(sha))throw new HttpError(409,'RELEASE_REVOKED','Bundle is revoked.');
 const {content}=z.object({content:z.string().min(4).max(524288).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).strict().parse(req.body);
 const bytes=Buffer.from(content,'base64');if(!bytes.length||bytes.length>393216||bytes.toString('base64')!==content)throw new HttpError(400,'INVALID_PART','Invalid bundle part.');
 await pool.query('DELETE FROM scout_update_staging WHERE created_at < now() - interval \'24 hours\'');
 await pool.query('INSERT INTO scout_update_staging(sha256,part,content) VALUES($1,$2,$3) ON CONFLICT(sha256,part) DO UPDATE SET content=EXCLUDED.content,created_at=now()',[sha,part,bytes]);
 res.status(204).end();
});
scoutUpdateRouter.put('/publish',async(req,res)=>{
 publisher(req.get('authorization'));
 const {manifest,signature}=z.object({manifest:z.string().max(4096),signature:z.string().max(2048).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).strict().parse(req.body);
 const m=signed(manifest,signature);
 if(scoutUpdatePolicy(process.env).revoked(m.sha256))throw new HttpError(409,'RELEASE_REVOKED','Bundle is revoked.');
 const c=await pool.connect();
 try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['scout-update-'+m.runtime]);
 const prev=await c.query<{sequence:number;manifest:string;signature:string}>('SELECT sequence,manifest,signature FROM scout_update_releases WHERE runtime=$1',[m.runtime]);
 if(prev.rows[0]&&prev.rows[0].sequence>=m.sequence){if(prev.rows[0].manifest===manifest&&prev.rows[0].signature===signature){await c.query('COMMIT');res.status(204).end();return;}throw new HttpError(409,'RELEASE_SEQUENCE','Release sequence must increase.');}
 const existing=await c.query<{content:Buffer}>('SELECT content FROM scout_update_bundles WHERE sha256=$1',[m.sha256]);
 let bytes=existing.rows[0]?.content;
 if(!bytes){const parts=await c.query<{part:number;content:Buffer}>('SELECT part,content FROM scout_update_staging WHERE sha256=$1 ORDER BY part FOR UPDATE',[m.sha256]);if(!parts.rows.length||parts.rows.some((p,i)=>p.part!==i))throw new HttpError(409,'MISSING_PARTS','Incomplete bundle.');bytes=Buffer.concat(parts.rows.map(p=>p.content));}
 if(bytes.length!==m.size||hash(bytes)!==m.sha256)throw new HttpError(409,'BUNDLE_HASH','Bundle integrity check failed.');
 await c.query('INSERT INTO scout_update_bundles(sha256,content) VALUES($1,$2) ON CONFLICT DO NOTHING',[m.sha256,bytes]);
 await c.query('INSERT INTO scout_update_releases(runtime,sequence,sha256,manifest,signature) VALUES($1,$2,$3,$4,$5) ON CONFLICT(runtime) DO UPDATE SET sequence=EXCLUDED.sequence,sha256=EXCLUDED.sha256,manifest=EXCLUDED.manifest,signature=EXCLUDED.signature,published_at=now()',[m.runtime,m.sequence,m.sha256,manifest,signature]);
 await c.query('DELETE FROM scout_update_staging WHERE sha256=$1',[m.sha256]);await c.query('COMMIT');res.status(201).end();
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});
