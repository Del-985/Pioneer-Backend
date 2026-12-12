import {createHash} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {HttpError} from '../../lib/http-error.js';

// Spool exact verified bytes privately, with bounded heap and explicit cleanup.
export async function spoolVerifiedDocument(source:AsyncIterable<Uint8Array>,expectedSize:string|number|null,expectedChecksum:string|null,maxBytes:number,signal?:AbortSignal){
 const expected=Number(expectedSize);
 if(!Number.isSafeInteger(expected)||expected<1||expected>maxBytes)throw new HttpError(400,'DOCUMENT_SIZE_INVALID','Document size is invalid.');
 const directory=await mkdtemp(join(tmpdir(),'pioneer-document-'));
 const path=join(directory,'content');
 const cleanup=()=>rm(directory,{recursive:true,force:true});
 const digest=createHash('sha256');let size=0;
 async function* checked(){
  for await(const raw of source){
   const chunk=Buffer.isBuffer(raw)?raw:Buffer.from(raw);
   size+=chunk.length;if(size>expected||size>maxBytes)throw new HttpError(413,'DOCUMENT_SIZE_MISMATCH','Document exceeds the upload intent.');
   digest.update(chunk);yield chunk;
  }
 }
 try{
  await pipeline(Readable.from(checked()),createWriteStream(path,{flags:'wx',mode:0o600}),{signal});
  if(size!==expected)throw new HttpError(409,'DOCUMENT_SIZE_MISMATCH','Document size does not match the upload intent.');
  const checksum=digest.digest('hex');
  if(expectedChecksum&&expectedChecksum.toLowerCase()!==checksum)throw new HttpError(409,'DOCUMENT_CHECKSUM_MISMATCH','Document checksum does not match the upload intent.');
  return {path,size,checksum,cleanup};
 }catch(error){await cleanup();throw error;}
}
