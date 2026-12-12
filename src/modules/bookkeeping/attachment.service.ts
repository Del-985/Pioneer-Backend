import { env } from '../../config/env.js';
import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { verifiedDocumentChecksum } from './document-integrity.js';
import type { z } from 'zod';
import { pool } from '../../db/pool.js';
import { HttpError } from '../../lib/http-error.js';
import { paginationMeta } from '../../lib/pagination.js';
import { writeAuditEvent } from '../audit/admin-audit.service.js';
import { assertBookkeepingBusinessUnit } from './bookkeeping-authorization.service.js';
import {
  attachmentListQuerySchema,
  createAttachmentUploadIntentSchema,
} from './completion.schemas.js';
import {
  createDownloadUrl,
  createUploadUrl,
  isObjectStorageConfigured,
  copyVerifiedDocumentObject,
} from './object-storage.service.js';

type ListQuery = z.infer<typeof attachmentListQuerySchema>;
type CreateInput = z.infer<typeof createAttachmentUploadIntentSchema>;

type AttachmentRow = {
  id: string;
  legal_entity_id: string;
  business_unit_id: string;
  file_id: string;
  storage_key: string;
  file_name: string;
  content_type: string | null;
  byte_size: string | null;
  checksum_sha256: string | null;
  file_status: 'active' | 'archived';
  file_metadata: Record<string, unknown>;
  target_type: string;
  target_id: string;
  category: string;
  description: string | null;
  status: 'active' | 'archived';
  created_by_user_id: string | null;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

type StoredAttachmentContentRow = {
  content: Buffer;
  file_name: string;
  content_type: string | null;
  byte_size: string | null;
};

function mapAttachment(row: AttachmentRow) {
  return {
    id: row.id,
    legalEntityId: row.legal_entity_id,
    businessUnitId: row.business_unit_id,
    fileId: row.file_id,
    storageKey: row.storage_key,
    fileName: row.file_name,
    contentType: row.content_type,
    byteSize: row.byte_size === null ? null : Number(row.byte_size),
    checksumSha256: row.checksum_sha256,
    targetType: row.target_type,
    targetId: row.target_id,
    category: row.category,
    description: row.description,
    status: row.status,
    storageProvider: row.file_metadata?.storageProvider ?? 'object_storage',
    uploadStatus: row.file_metadata?.uploadStatus ?? null,
    createdByUserId: row.created_by_user_id,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const selectAttachment = `
  SELECT ba.id,ba.legal_entity_id,ba.business_unit_id,ba.file_id,
         f.storage_key,f.file_name,f.content_type,f.byte_size::text,f.checksum_sha256,
         f.status AS file_status,f.metadata AS file_metadata,
         ba.target_type,ba.target_id,ba.category,ba.description,ba.status,
         ba.created_by_user_id,ba.archived_at,ba.created_at,ba.updated_at
  FROM bookkeeping_attachments ba
  JOIN files f ON f.id=ba.file_id`;

async function loadAttachmentRow(businessUnitId: string, attachmentId: string, client?: PoolClient) {
  const result = await (client ?? pool).query<AttachmentRow>(
    `${selectAttachment} WHERE ba.id=$1 AND ba.business_unit_id=$2${client ? ' FOR UPDATE OF ba,f' : ''}`,
    [attachmentId, businessUnitId]
  );
  const row = result.rows[0];
  if (!row) throw new HttpError(404, 'ATTACHMENT_NOT_FOUND', 'Bookkeeping attachment not found.');
  return row;
}

export async function listBookkeepingAttachments(userId: string, query: ListQuery) {
  await assertBookkeepingBusinessUnit(userId, query.businessUnitId, 'bookkeeping.read');
  const result = await pool.query<AttachmentRow>(
    `${selectAttachment}
     WHERE ba.business_unit_id=$1
       AND ($2::text IS NULL OR ba.target_type=$2)
       AND ($3::uuid IS NULL OR ba.target_id=$3)
       AND ($4::text IS NULL OR ba.status=$4)
     ORDER BY ba.created_at DESC
     LIMIT $5 OFFSET $6`,
    [query.businessUnitId, query.targetType ?? null, query.targetId ?? null, query.status ?? null, query.limit, query.offset]
  );
  return { data: result.rows.map(mapAttachment), meta: paginationMeta(query, result.rows.length) };
}

export async function getBookkeepingAttachment(userId: string, businessUnitId: string, attachmentId: string) {
  await assertBookkeepingBusinessUnit(userId, businessUnitId, 'bookkeeping.read');
  return mapAttachment(await loadAttachmentRow(businessUnitId, attachmentId));
}

function safeFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 160) || 'attachment';
}

export async function createBookkeepingAttachmentUploadIntent(userId: string, input: CreateInput) {
  if(input.byteSize<=0||input.byteSize>env.BOOKKEEPING_UPLOAD_MAX_BYTES)throw new HttpError(413,'UPLOAD_TOO_LARGE','Attachment exceeds the permitted size.');
  const context = await assertBookkeepingBusinessUnit(userId, input.businessUnitId, 'bookkeeping.write');
  const useObjectStorage = isObjectStorageConfigured();
  const storageKey = `bookkeeping/${context.legalEntityId}/${input.businessUnitId}/${randomUUID()}/${safeFileName(input.fileName)}`;
  const stagingKey = useObjectStorage ? `staging/${storageKey}` : null;
  const uploadUrl = useObjectStorage
    ? await createUploadUrl({ storageKey: stagingKey!, contentType: input.contentType, byteSize: input.byteSize })
    : null;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM business_units WHERE id=$1 FOR UPDATE',[input.businessUnitId]);
    const usage=await client.query<{used:string}>("SELECT COALESCE(SUM(byte_size),0)::text AS used FROM files WHERE business_unit_id=$1 AND category='bookkeeping_attachment' AND (metadata->>'uploadStatus'='uploaded' OR created_at>now()-interval '1 day')",[input.businessUnitId]);
    if(Number(usage.rows[0]?.used||0)+input.byteSize>env.BOOKKEEPING_UPLOAD_QUOTA_BYTES)throw new HttpError(413,'UPLOAD_QUOTA_EXCEEDED','Attachment storage quota exceeded. Contact your administrator.');
    const fileResult = await client.query<{ id: string }>(
      `INSERT INTO files (
         business_unit_id,storage_key,file_name,content_type,byte_size,checksum_sha256,
         category,metadata,uploaded_by_user_id
       ) VALUES ($1,$2,$3,$4,$5,$6,'bookkeeping_attachment',$7::jsonb,$8)
       RETURNING id`,
      [
        input.businessUnitId,
        storageKey,
        input.fileName,
        input.contentType,
        input.byteSize,
        input.checksumSha256 ?? null,
        JSON.stringify({
          uploadStatus: 'pending',
          storageProvider: useObjectStorage ? 'object_storage' : 'database',
          ...(stagingKey ? { stagingKey } : {}),
        }),
        userId,
      ]
    );
    const fileId = fileResult.rows[0]?.id;
    if (!fileId) throw new HttpError(500, 'FILE_CREATE_FAILED', 'Attachment file metadata could not be created.');

    const attachmentResult = await client.query<AttachmentRow>(
      `INSERT INTO bookkeeping_attachments (
         legal_entity_id,business_unit_id,file_id,target_type,target_id,category,description,created_by_user_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id,legal_entity_id,business_unit_id,file_id,
         $9::text AS storage_key,$10::text AS file_name,$11::text AS content_type,$12::bigint::text AS byte_size,
         $13::text AS checksum_sha256,'active'::text AS file_status,$14::jsonb AS file_metadata,
         target_type,target_id,category,description,status,
         created_by_user_id,archived_at,created_at,updated_at`,
      [
        context.legalEntityId,
        input.businessUnitId,
        fileId,
        input.targetType,
        input.targetId,
        input.category,
        input.description ?? null,
        userId,
        storageKey,
        input.fileName,
        input.contentType,
        input.byteSize,
        input.checksumSha256 ?? null,
        JSON.stringify({
          uploadStatus: 'pending',
          storageProvider: useObjectStorage ? 'object_storage' : 'database',
          ...(stagingKey ? { stagingKey } : {}),
        }),
      ]
    );
    const row = attachmentResult.rows[0];
    if (!row) throw new HttpError(500, 'ATTACHMENT_CREATE_FAILED', 'Bookkeeping attachment could not be created.');
    await client.query('COMMIT');

    await writeAuditEvent({
      actorUserId: userId,
      legalEntityId: context.legalEntityId,
      businessUnitId: input.businessUnitId,
      action: 'bookkeeping.attachment.created',
      resourceType: 'bookkeeping_attachment',
      resourceId: row.id,
      metadata: {
        fileId,
        targetType: input.targetType,
        targetId: input.targetId,
        category: input.category,
        storageProvider: useObjectStorage ? 'object_storage' : 'database',
      },
    });

    return {
      attachment: mapAttachment(row),
      upload: useObjectStorage
        ? {
            provider: 'object_storage' as const,
            url: uploadUrl!,
            method: 'PUT' as const,
            contentType: input.contentType,
            expiresInSeconds: 900,
          }
        : {
            provider: 'database' as const,
            url: `/api/bookkeeping/attachments/${row.id}/content?businessUnitId=${encodeURIComponent(input.businessUnitId)}`,
            method: 'POST' as const,
            contentType: 'application/octet-stream',
            credentials: 'include' as const,
          },
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function withAttachmentLock<T>(businessUnitId: string, attachmentId: string, action: (row: AttachmentRow, client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await action(await loadAttachmentRow(businessUnitId, attachmentId, client), client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function assertAttachmentActive(row: AttachmentRow) {
  if (row.status !== 'active' || row.file_status !== 'active') {
    throw new HttpError(409, 'ATTACHMENT_ARCHIVED', 'Archived attachments cannot receive uploads.');
  }
}

function assertPendingIntentFresh(row:AttachmentRow){if(Date.now()-new Date(row.created_at).getTime()>=24*60*60*1000)throw new HttpError(409,'ATTACHMENT_INTENT_EXPIRED','Upload intent expired. Create a new attachment.');}

async function sealAttachment(client: PoolClient, row: AttachmentRow, checksum: string, userId: string, storageKey = row.storage_key) {
  await client.query(
    `UPDATE files SET storage_key=$2,checksum_sha256=$3,
       metadata=(metadata-'stagingKey') || jsonb_build_object('uploadStatus','uploaded','sealedAt',now(),'sealedByUserId',$4::text)
       WHERE id=$1`,
    [row.file_id,storageKey,checksum,userId]
  );
  await client.query(
    `INSERT INTO audit_log(actor_user_id,legal_entity_id,business_unit_id,action,resource_type,resource_id,metadata)
      VALUES($1,$2,$3,'bookkeeping.attachment.upload_completed','bookkeeping_attachment',$4,$5::jsonb)`,
    [userId,row.legal_entity_id,row.business_unit_id,row.id,JSON.stringify({fileId:row.file_id,checksumSha256:checksum})]
  );
}

// Stream incoming bytes into transaction-local bounded chunks. The final
// immutable bytea is assembled inside PostgreSQL, not in the Node heap.
export async function storeBookkeepingAttachmentStream(
  userId:string,businessUnitId:string,attachmentId:string,source:AsyncIterable<Uint8Array>
){
  await assertBookkeepingBusinessUnit(userId,businessUnitId,'bookkeeping.write');
  return withAttachmentLock(businessUnitId,attachmentId,async(row,client)=>{
    assertAttachmentActive(row);
    if(row.file_metadata?.storageProvider!=='database')throw new HttpError(409,'ATTACHMENT_STORAGE_PROVIDER_MISMATCH','This attachment uses external object storage.');
    if(row.file_metadata?.uploadStatus==='uploaded'||row.file_metadata?.sealedAt)throw new HttpError(409,'ATTACHMENT_IMMUTABLE','Upload a new attachment to correct this document.');
    assertPendingIntentFresh(row);
    const expected=Number(row.byte_size);
    if(!Number.isSafeInteger(expected)||expected<1||expected>env.BOOKKEEPING_UPLOAD_MAX_BYTES)throw new HttpError(400,'DOCUMENT_SIZE_INVALID','Document size is invalid.');
    await client.query('CREATE TEMP TABLE pioneer_upload_chunks (seq integer PRIMARY KEY, content bytea NOT NULL) ON COMMIT DROP');
    const digest=createHash('sha256'),buffer=Buffer.alloc(256*1024);
    let total=0,used=0,seq=0;
    const flush=async()=>{if(used){await client.query('INSERT INTO pg_temp.pioneer_upload_chunks(seq,content) VALUES($1,$2)',[seq++,buffer.subarray(0,used)]);used=0;}};
    for await(const raw of source){
      const chunk=Buffer.isBuffer(raw)?raw:Buffer.from(raw);
      total+=chunk.length;
      if(total>expected||total>env.BOOKKEEPING_UPLOAD_MAX_BYTES)throw new HttpError(413,'DOCUMENT_SIZE_MISMATCH','Document exceeds the upload intent.');
      digest.update(chunk);
      for(let offset=0;offset<chunk.length;){
        const n=Math.min(buffer.length-used,chunk.length-offset);
        chunk.copy(buffer,used,offset,offset+n);used+=n;offset+=n;
        if(used===buffer.length)await flush();
      }
    }
    if(total!==expected)throw new HttpError(409,'DOCUMENT_SIZE_MISMATCH','Document size does not match the upload intent.');
    const checksum=digest.digest('hex');
    if(row.checksum_sha256&&row.checksum_sha256.toLowerCase()!==checksum)throw new HttpError(409,'DOCUMENT_CHECKSUM_MISMATCH','Document checksum does not match the upload intent.');
    await flush();
    // Recheck the grant after receiving the stream, before committing evidence.
    await assertBookkeepingBusinessUnit(userId,businessUnitId,'bookkeeping.write');
    const stored=await client.query("INSERT INTO bookkeeping_attachment_contents(file_id,content) SELECT $1,string_agg(content,''::bytea ORDER BY seq) FROM pg_temp.pioneer_upload_chunks ON CONFLICT(file_id) DO NOTHING RETURNING file_id",[row.file_id]);
    if(!stored.rows[0])throw new HttpError(409,'ATTACHMENT_IMMUTABLE','This document already has stored content.');
    await sealAttachment(client,row,checksum,userId);
    return {id:attachmentId,fileId:row.file_id,byteSize:total};
  });
}
export async function storeBookkeepingAttachmentContent(userId:string,businessUnitId:string,attachmentId:string,content:Buffer){
  return storeBookkeepingAttachmentStream(userId,businessUnitId,attachmentId,(async function*(){yield content;})());
}

export async function completeBookkeepingAttachment(userId: string, businessUnitId: string, attachmentId: string) {
  await assertBookkeepingBusinessUnit(userId,businessUnitId,'bookkeeping.write');
  await withAttachmentLock(businessUnitId,attachmentId,async(row,client)=>{
    assertAttachmentActive(row);
    if (row.file_metadata?.uploadStatus === 'uploaded' && row.file_metadata?.sealedAt) return;
    assertPendingIntentFresh(row);
    if (row.file_metadata?.storageProvider === 'database') {
      const stored=await client.query<{content:Buffer}>('SELECT content FROM bookkeeping_attachment_contents WHERE file_id=$1',[row.file_id]);
      if(!stored.rows[0])throw new HttpError(409,'ATTACHMENT_UPLOAD_INCOMPLETE','Upload the document before completing it.');
      await sealAttachment(client,row,verifiedDocumentChecksum(stored.rows[0].content,row.byte_size,row.checksum_sha256,100*1024*1024),userId);
    } else {
      // Presigned PUT links target staging only. Snapshot the exact verified bytes to
      // a fresh server-only key; replaying the staging URL cannot alter the final file.
      const staging=typeof row.file_metadata?.stagingKey==='string'?row.file_metadata.stagingKey:row.storage_key;
      if(!row.content_type)throw new HttpError(409,'ATTACHMENT_UPLOAD_INCOMPLETE','Document content type is missing.');
      const finalKey=`bookkeeping/final/${row.legal_entity_id}/${businessUnitId}/${randomUUID()}/${safeFileName(row.file_name)}`;
      const checksum=await copyVerifiedDocumentObject(staging,finalKey,row.content_type,row.byte_size,row.checksum_sha256,env.BOOKKEEPING_UPLOAD_MAX_BYTES);
      await assertBookkeepingBusinessUnit(userId,businessUnitId,'bookkeeping.write');
      await sealAttachment(client,row,checksum,userId,finalKey);
    }
  });
  return getBookkeepingAttachment(userId,businessUnitId,attachmentId);
}

export async function getStoredBookkeepingAttachmentContent(userId: string, businessUnitId: string, attachmentId: string) {
  await assertBookkeepingBusinessUnit(userId, businessUnitId, 'bookkeeping.read');
  const row = await loadAttachmentRow(businessUnitId, attachmentId);
  if (row.file_metadata?.storageProvider !== 'database') {
    throw new HttpError(409, 'ATTACHMENT_STORAGE_PROVIDER_MISMATCH', 'This attachment uses external object storage.');
  }
  if (row.file_metadata?.uploadStatus !== 'uploaded') {
    throw new HttpError(409, 'ATTACHMENT_UPLOAD_INCOMPLETE', 'The attachment upload has not been completed.');
  }
  const result = await pool.query<StoredAttachmentContentRow>(
    `SELECT bac.content,f.file_name,f.content_type,f.byte_size::text
     FROM bookkeeping_attachment_contents bac
     JOIN files f ON f.id=bac.file_id
     WHERE bac.file_id=$1 AND f.business_unit_id=$2`,
    [row.file_id, businessUnitId]
  );
  const stored = result.rows[0];
  if (!stored) throw new HttpError(404, 'ATTACHMENT_FILE_NOT_FOUND', 'Stored attachment content was not found.');
  verifiedDocumentChecksum(stored.content,row.byte_size,row.checksum_sha256,100*1024*1024);
  return {
    content: stored.content,
    fileName: stored.file_name,
    contentType: stored.content_type || 'application/octet-stream',
    byteSize: stored.byte_size === null ? stored.content.length : Number(stored.byte_size),
  };
}

export async function getBookkeepingAttachmentDownload(userId: string, businessUnitId: string, attachmentId: string) {
  const row = await loadAttachmentRow(businessUnitId, attachmentId);
  await assertBookkeepingBusinessUnit(userId, businessUnitId, 'bookkeeping.read');
  if (row.file_metadata?.uploadStatus !== 'uploaded') {
    throw new HttpError(409, 'ATTACHMENT_UPLOAD_INCOMPLETE', 'The attachment upload has not been completed.');
  }
  const attachment = mapAttachment(row);
  if (row.file_metadata?.storageProvider === 'database') {
    return {
      attachment,
      download: {
        provider: 'database' as const,
        url: `/api/bookkeeping/attachments/${attachmentId}/content?businessUnitId=${encodeURIComponent(businessUnitId)}`,
        method: 'GET' as const,
        credentials: 'include' as const,
      },
    };
  }
  const url = await createDownloadUrl(row.storage_key);
  return {
    attachment,
    download: { provider: 'object_storage' as const, url, method: 'GET' as const, expiresInSeconds: 900 },
  };
}

export async function archiveBookkeepingAttachment(userId: string, businessUnitId: string, attachmentId: string) {
  await assertBookkeepingBusinessUnit(userId,businessUnitId,'bookkeeping.write');
  return withAttachmentLock(businessUnitId,attachmentId,async(current,client)=>{
    if(current.status!=='archived'){
      await client.query("UPDATE bookkeeping_attachments SET status='archived',archived_at=now(),archived_by_user_id=$3 WHERE id=$1 AND business_unit_id=$2",[attachmentId,businessUnitId,userId]);
      await client.query("UPDATE files SET status='archived' WHERE id=$1",[current.file_id]);
      await client.query(`INSERT INTO audit_log(actor_user_id,legal_entity_id,business_unit_id,action,resource_type,resource_id,metadata)
        VALUES($1,$2,$3,'bookkeeping.attachment.archived','bookkeeping_attachment',$4,$5::jsonb)`,
        [userId,current.legal_entity_id,businessUnitId,attachmentId,JSON.stringify({fileId:current.file_id})]);
    }
    return {id:attachmentId,status:'archived' as const};
  });
}

export async function deleteBookkeepingAttachment(userId: string, businessUnitId: string, attachmentId: string) {
  // Preserve the existing DELETE client contract but archive evidence instead.
  await archiveBookkeepingAttachment(userId,businessUnitId,attachmentId);
  return {id:attachmentId,deleted:true as const,archived:true as const};
}
