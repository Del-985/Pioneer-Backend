import { createHash } from 'node:crypto';
import { HttpError } from '../../lib/http-error.js';
export function verifiedDocumentChecksum(content: Buffer, expectedSize: string|number|null, expectedChecksum: string|null, maxBytes: number): string {
  if(content.length<1||content.length>maxBytes)throw new HttpError(400,'DOCUMENT_SIZE_INVALID','Document size is invalid.');
  if(expectedSize!==null&&Number(expectedSize)!==content.length)throw new HttpError(409,'DOCUMENT_SIZE_MISMATCH','Document size does not match the upload intent.');
  const checksum=createHash('sha256').update(content).digest('hex');
  if(expectedChecksum!==null&&expectedChecksum.toLowerCase()!==checksum)throw new HttpError(409,'DOCUMENT_CHECKSUM_MISMATCH','Document checksum does not match the upload intent.');
  return checksum;
}
