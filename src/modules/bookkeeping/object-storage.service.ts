import {createReadStream} from 'node:fs';
import {Readable} from 'node:stream';
import {spoolVerifiedDocument} from './document-stream.js';
import { verifiedDocumentChecksum } from './document-integrity.js';
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../../config/env.js';
import { HttpError } from '../../lib/http-error.js';

let client: S3Client | null = null;

function requireStorageConfig() {
  if (
    !env.OBJECT_STORAGE_BUCKET ||
    !env.OBJECT_STORAGE_ACCESS_KEY_ID ||
    !env.OBJECT_STORAGE_SECRET_ACCESS_KEY
  ) {
    throw new HttpError(
      503,
      'OBJECT_STORAGE_NOT_CONFIGURED',
      'Object storage is not configured.'
    );
  }

  return {
    bucket: env.OBJECT_STORAGE_BUCKET,
    region: env.OBJECT_STORAGE_REGION,
    endpoint: env.OBJECT_STORAGE_ENDPOINT,
    accessKeyId: env.OBJECT_STORAGE_ACCESS_KEY_ID,
    secretAccessKey: env.OBJECT_STORAGE_SECRET_ACCESS_KEY,
    forcePathStyle: env.OBJECT_STORAGE_FORCE_PATH_STYLE,
    expiresIn: env.OBJECT_STORAGE_PRESIGN_SECONDS,
  };
}

function storageClient() {
  if (client) return client;
  const config = requireStorageConfig();
  const clientConfig: S3ClientConfig = {
    region: config.region,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    forcePathStyle: config.forcePathStyle,
  };
  if (config.endpoint) clientConfig.endpoint = config.endpoint;
  client = new S3Client(clientConfig);
  return client;
}

export function isObjectStorageConfigured() {
  return Boolean(
    env.OBJECT_STORAGE_BUCKET &&
    env.OBJECT_STORAGE_ACCESS_KEY_ID &&
    env.OBJECT_STORAGE_SECRET_ACCESS_KEY
  );
}

export async function createUploadUrl(input: {
  storageKey: string;
  contentType: string;
  byteSize: number;
}) {
  const config = requireStorageConfig();
  const command = new PutObjectCommand({
    Bucket: config.bucket,
    Key: input.storageKey,
    ContentType: input.contentType,
    ContentLength: input.byteSize,
  });
  return getSignedUrl(storageClient(), command, { expiresIn: config.expiresIn });
}

export async function createDownloadUrl(storageKey: string) {
  const config = requireStorageConfig();
  const command = new GetObjectCommand({ Bucket: config.bucket, Key: storageKey });
  return getSignedUrl(storageClient(), command, { expiresIn: config.expiresIn });
}

export async function verifyUploadedObject(storageKey: string, contentType: string, byteSize: number) {
  const config = requireStorageConfig();
  try {
    const head = await storageClient().send(new HeadObjectCommand({
      Bucket: config.bucket,
      Key: storageKey,
    }));
    if (Number(head.ContentLength ?? 0) !== byteSize || head.ContentType !== contentType) {
      throw new HttpError(409, 'PHOTO_UPLOAD_MISMATCH',
        'Uploaded file size or content type does not match the photo request.');
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(409, 'PHOTO_UPLOAD_NOT_FOUND',
      'The photo was not found in object storage. Complete the upload before confirming.');
  }
}

export async function readBoundedObject(storageKey:string,maxBytes:number):Promise<Buffer>{
 const config=requireStorageConfig();
 const result=await storageClient().send(new GetObjectCommand({Bucket:config.bucket,Key:storageKey}));
 if(!result.Body)throw new HttpError(404,'OBJECT_MISSING','Object content unavailable.');
 const chunks:Buffer[]=[];let size=0;
 for await(const chunk of result.Body as AsyncIterable<Uint8Array>){
  size+=chunk.length;if(size>maxBytes)throw new HttpError(413,'OBJECT_TOO_LARGE','File exceeds mobile size limit.');
  chunks.push(Buffer.from(chunk));
 }
 return Buffer.concat(chunks);
}
export async function putBoundedObject(storageKey:string,contentType:string,content:Buffer){
 const config=requireStorageConfig();
 await storageClient().send(new PutObjectCommand({Bucket:config.bucket,Key:storageKey,ContentType:contentType,ContentLength:content.length,Body:content}));
}

export async function readVerifiedDocumentObject(storageKey:string,contentType:string,expectedSize:string|number|null,expectedChecksum:string|null,maxBytes:number){
  const config=requireStorageConfig();
  const result=await storageClient().send(new GetObjectCommand({Bucket:config.bucket,Key:storageKey}));
  if(!result.Body||result.ContentType!==contentType)throw new HttpError(409,'DOCUMENT_UPLOAD_MISMATCH','Uploaded document content type does not match the upload intent.');
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of result.Body as AsyncIterable<Uint8Array>){
    size+=chunk.length;if(size>maxBytes)throw new HttpError(413,'OBJECT_TOO_LARGE','Document exceeds size limit.');
    chunks.push(Buffer.from(chunk));
  }
  const content=Buffer.concat(chunks);
  return {content,checksum:verifiedDocumentChecksum(content,expectedSize,expectedChecksum,maxBytes)};
}

export async function copyVerifiedDocumentObject(stagingKey:string,finalKey:string,contentType:string,expectedSize:string|number|null,expectedChecksum:string|null,maxBytes:number){
 const config=requireStorageConfig(),signal=AbortSignal.timeout(90_000);
 const result=await storageClient().send(new GetObjectCommand({Bucket:config.bucket,Key:stagingKey}),{abortSignal:signal});
 if(!(result.Body instanceof Readable))throw new HttpError(404,'OBJECT_MISSING','Object content unavailable.');
 const source=result.Body;
 try{
  if(result.ContentType!==contentType||Number(result.ContentLength)!==Number(expectedSize))throw new HttpError(409,'DOCUMENT_UPLOAD_MISMATCH','Uploaded document does not match the upload intent.');
  const verified=await spoolVerifiedDocument(source,expectedSize,expectedChecksum,maxBytes,signal);
  try{
   const stream=createReadStream(verified.path);
   try{await storageClient().send(new PutObjectCommand({Bucket:config.bucket,Key:finalKey,ContentType:contentType,ContentLength:verified.size,Body:stream}),{abortSignal:signal});}
   finally{stream.destroy();}
   return verified.checksum;
  }finally{await verified.cleanup();}
 }finally{source.destroy();}
}
