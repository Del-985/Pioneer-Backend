import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {spoolVerifiedDocument} from '../src/modules/bookkeeping/document-stream.js';
const bytes=Buffer.from('private financial evidence');
const hash=createHash('sha256').update(bytes).digest('hex');
async function* source(){yield bytes.subarray(0,5);yield bytes.subarray(5);}
test('document spool validates bytes, checksum and removes private temporary file',async()=>{const result=await spoolVerifiedDocument(source(),bytes.length,hash,1024);try{assert.equal(result.checksum,hash);assert.equal(result.size,bytes.length);assert.deepEqual(await readFile(result.path),bytes);assert.equal((await stat(result.path)).mode&0o777,0o600);}finally{await result.cleanup();}await assert.rejects(stat(result.path));});
test('document spool rejects oversized, truncated and mismatched documents',async()=>{await assert.rejects(spoolVerifiedDocument(source(),bytes.length-1,hash,1024),/exceeds/i);await assert.rejects(spoolVerifiedDocument(source(),bytes.length+1,hash,1024),/size/i);await assert.rejects(spoolVerifiedDocument(source(),bytes.length,'0'.repeat(64),1024),/checksum/i);});
