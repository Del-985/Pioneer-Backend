import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../../lib/http-error.js';
const KEY_LENGTH=64, COST=131072, LEGACY=16384, BLOCK_SIZE=8, PARALLELIZATION=1;
const concurrency=Math.max(1,Math.min(4,Number(process.env.SCRYPT_CONCURRENCY)||1));
let active=0;
const waiting: Array<()=>void>=[];
async function acquire(){if(active<concurrency){active++;return;}if(waiting.length>=12)throw new HttpError(503,'AUTH_BUSY','Authentication is busy. Please retry shortly.');await new Promise<void>(resolve=>waiting.push(resolve));}
function release(){const next=waiting.shift();if(next)next();else active--;}
async function derive(password:string,salt:Buffer,cost:number):Promise<Buffer>{
 await acquire();try{return await new Promise<Buffer>((resolve,reject)=>scrypt(password,salt,KEY_LENGTH,{N:cost,r:BLOCK_SIZE,p:PARALLELIZATION,maxmem:160*1024*1024},(error,key)=>error?reject(error):resolve(key)));}finally{release();}
}
export async function hashPassword(password:string):Promise<string>{
 const salt=randomBytes(16),key=await derive(password,salt,COST);
 return ['scrypt',COST,BLOCK_SIZE,PARALLELIZATION,salt.toString('base64url'),key.toString('base64url')].join('$');
}
export function passwordNeedsRehash(encoded:string):boolean{return encoded.startsWith('scrypt$16384$8$1$');}
export async function verifyPassword(password:string,encoded:string):Promise<boolean>{
 const parts=encoded.split('$');if(parts.length!==6||parts[0]!=='scrypt')return false;
 const cost=Number(parts[1]);if(![COST,LEGACY].includes(cost)||parts[2]!=='8'||parts[3]!=='1')return false;
 const salt=Buffer.from(parts[4]||'','base64url'),expected=Buffer.from(parts[5]||'','base64url');
 if(salt.length!==16||expected.length!==KEY_LENGTH)return false;
 const actual=await derive(password,salt,cost);return timingSafeEqual(expected,actual);
}
