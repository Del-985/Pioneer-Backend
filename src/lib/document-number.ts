import type { PoolClient } from 'pg';
import { HttpError } from './http-error.js';

export type DocumentKind='estimate'|'invoice';

/** Must be called inside the same transaction that inserts the document.
 * The counter row serializes concurrent creates; existing canonical numbers
 * (including historical imports) are taken into account. Rollbacks roll back
 * the reservation too, and voiding a document never releases its number.
 */
export async function nextDocumentNumber(client:PoolClient,businessUnitId:string,kind:DocumentKind):Promise<string>{
 const prefix=kind==='estimate'?'E':'I';
 const table=kind==='estimate'?'estimates':'invoices';
 const column=kind==='estimate'?'estimate_number':'invoice_number';
 const result=await client.query<{number:string}>(`
  INSERT INTO document_number_counters AS counter(business_unit_id,kind,last_number)
  SELECT $1,$2,COALESCE(MAX(CASE WHEN ${column} ~ $3 THEN substring(${column} FROM 3)::numeric END),0)+1
  FROM ${table} WHERE business_unit_id=$1
  ON CONFLICT(business_unit_id,kind) DO UPDATE
  SET last_number=GREATEST(counter.last_number+1,EXCLUDED.last_number)
  RETURNING last_number::text AS number`,[businessUnitId,kind,'^'+prefix+'-[0-9]{4,78}$']);
 const number=result.rows[0]?.number;
 if(!number||!/^\d+$/.test(number))throw new HttpError(500,'DOCUMENT_NUMBER_UNAVAILABLE','Unable to reserve a document number.');
 return prefix+'-'+number.padStart(4,'0');
}
