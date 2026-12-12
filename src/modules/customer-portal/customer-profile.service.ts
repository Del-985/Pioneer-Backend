import {createHash,randomBytes} from 'node:crypto';
import nodemailer from 'nodemailer';
import {env} from '../../config/env.js';
import type { PoolClient } from 'pg';
import type { z } from 'zod';
import { pool } from '../../db/pool.js';
import { HttpError } from '../../lib/http-error.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import type { CustomerAuthContext } from './customer-auth.service.js';
import type {
  customerPasswordChangeSchema,
  customerProfileUpdateSchema,
} from './customer-portal.schemas.js';

type ProfileUpdate = z.infer<typeof customerProfileUpdateSchema>;
type PasswordChange = z.infer<typeof customerPasswordChangeSchema>;

type ProfileRow = {
  id: string;
  display_name: string;
  email: string;
  phone: string | null;
  preferred_contact_method: 'text' | 'phone' | 'email';
  notify_service_confirmations: boolean;
  notify_schedule_changes: boolean;
  notify_weather_updates: boolean;
  notify_marketing: boolean;
  sms_transactional_consent: boolean;
  sms_transactional_consent_at: Date | null;
  created_at: Date;
};

const profileSql = `SELECT
  c.id, c.display_name, a.email, c.phone, c.preferred_contact_method,
  c.notify_service_confirmations, c.notify_schedule_changes,
  c.notify_weather_updates, c.notify_marketing,
  c.sms_transactional_consent, c.sms_transactional_consent_at,
  c.created_at
FROM customers c
JOIN customer_portal_accounts a
  ON a.customer_id = c.id
 AND a.id = $3
 AND a.status = 'active'
WHERE c.id = $1
  AND c.business_unit_id = $2
  AND c.status = 'active'`;

function mapProfile(row: ProfileRow, auth: CustomerAuthContext) {
  return {
    id: row.id,
    displayName: row.display_name,
    email: row.email,
    phone: row.phone,
    preferredContactMethod: row.preferred_contact_method,
    notifications: {
      serviceConfirmations: row.notify_service_confirmations,
      scheduleChanges: row.notify_schedule_changes,
      weatherUpdates: row.notify_weather_updates,
      marketing: row.notify_marketing,
    },
    smsConsent: row.sms_transactional_consent,
    smsConsentAt: row.sms_transactional_consent_at,
    siteKey: auth.siteKey,
    createdAt: row.created_at,
  };
}

function profileParams(auth: CustomerAuthContext) {
  return [auth.customerId, auth.businessUnitId, auth.accountId];
}

function requireProfile(row: ProfileRow | undefined) {
  if (!row) throw new HttpError(404, 'CUSTOMER_NOT_FOUND', 'The customer account no longer exists.');
  return row;
}

async function readProfileWithClient(auth: CustomerAuthContext, client: PoolClient) {
  const result = await client.query<ProfileRow>(profileSql, profileParams(auth));
  return requireProfile(result.rows[0]);
}

export async function getCustomerProfile(auth: CustomerAuthContext) {
  const result = await pool.query<ProfileRow>(profileSql, profileParams(auth));
  return mapProfile(requireProfile(result.rows[0]), auth);
}

export async function requestCustomerEmailChange(auth:CustomerAuthContext,input:{email:string;currentPassword:string}) {
  const email=input.email.trim().toLowerCase();
  if(!env.SMTP_HOST||!env.SMTP_FROM)throw new HttpError(503,'EMAIL_UNAVAILABLE','Email verification is unavailable. Please contact Pioneer.');
  const result=await pool.query<{password_hash:string;email:string}>("SELECT password_hash,email FROM customer_portal_accounts WHERE id=$1 AND status='active'",[auth.accountId]);
  const account=result.rows[0];
  if(!account||!(await verifyPassword(input.currentPassword,account.password_hash)))throw new HttpError(401,'CURRENT_PASSWORD_INVALID','The current password is incorrect.');
  if(email===account.email.toLowerCase())throw new HttpError(400,'EMAIL_UNCHANGED','Enter a different email address.');
  const token=randomBytes(16).toString('hex'),digest=createHash('sha256').update(token).digest('hex');
  const inserted=await pool.query(`INSERT INTO customer_email_change_codes(account_id,email,token_hash,password_hash,expires_at)
    SELECT id,$2,$3,password_hash,now()+interval '20 minutes' FROM customer_portal_accounts WHERE id=$1 AND password_hash=$4 AND status='active'
    ON CONFLICT(account_id) DO UPDATE SET email=EXCLUDED.email,token_hash=EXCLUDED.token_hash,password_hash=EXCLUDED.password_hash,expires_at=EXCLUDED.expires_at,created_at=now()
    WHERE customer_email_change_codes.created_at<now()-interval '2 minutes' RETURNING account_id`,[auth.accountId,email,digest,account.password_hash]);
  if(!inserted.rowCount)throw new HttpError(429,'EMAIL_CHANGE_COOLDOWN','Wait two minutes before requesting another verification code.');
  try {
    const transporter=nodemailer.createTransport({host:env.SMTP_HOST,port:env.SMTP_PORT,secure:env.SMTP_SECURE,requireTLS:!env.SMTP_SECURE,connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,...(env.SMTP_USER?{auth:{user:env.SMTP_USER,pass:env.SMTP_PASSWORD}}:{})});
    await transporter.sendMail({from:env.SMTP_FROM,to:{address:email,name:''},subject:'Verify your Pioneer account email change',text:'Your one-time email change code is '+token+'. It expires in 20 minutes. Ignore this message if you did not request it.'});
  }catch{await pool.query('DELETE FROM customer_email_change_codes WHERE account_id=$1 AND token_hash=$2',[auth.accountId,digest]);throw new HttpError(503,'EMAIL_UNAVAILABLE','Unable to send verification email.');}
}

export async function updateCustomerProfile(auth: CustomerAuthContext, input: ProfileUpdate) {
  const client = await pool.connect();
  const email = input.email?.trim().toLowerCase();
  try {
    await client.query('BEGIN');

    const current = await readProfileWithClient(auth, client);
    const effectiveSmsConsent = input.smsConsent ?? current.sms_transactional_consent;
    if (input.preferredContactMethod === 'text' && !effectiveSmsConsent) {
      throw new HttpError(400, 'SMS_CONSENT_REQUIRED', 'Consent to transactional text messages is required before text can be the preferred contact method.');
    }

    const preferredContactMethod = input.smsConsent === false
      && input.preferredContactMethod === undefined
      && current.preferred_contact_method === 'text'
      ? 'email'
      : (input.preferredContactMethod ?? null);

    if (email !== undefined && email !== current.email.toLowerCase()) {
      if(!input.emailVerificationCode)throw new HttpError(400,'EMAIL_VERIFICATION_REQUIRED','Verify the new email address before changing it.');
      const account=await client.query<{password_hash:string;email:string}>("SELECT password_hash,email FROM customer_portal_accounts WHERE id=$1 AND status='active' FOR UPDATE",[auth.accountId]);
      const locked=account.rows[0];
      if(!locked||locked.email.toLowerCase()!==current.email.toLowerCase())throw new HttpError(409,'PROFILE_CHANGED','Reload your profile and retry.');
      const proof=await client.query('DELETE FROM customer_email_change_codes WHERE account_id=$1 AND email=$2 AND token_hash=$3 AND password_hash=$4 AND expires_at>now() RETURNING account_id',[auth.accountId,email,createHash('sha256').update(input.emailVerificationCode.toLowerCase()).digest('hex'),locked.password_hash]);
      if(!proof.rowCount)throw new HttpError(400,'EMAIL_VERIFICATION_INVALID','Email verification code is invalid or expired.');
      await client.query(
        `UPDATE customer_portal_accounts
         SET email = $3
         WHERE id = $1 AND business_unit_id = $2 AND status = 'active'`,
        [auth.accountId, auth.businessUnitId, email]
      );
      await client.query('UPDATE customer_portal_sessions SET revoked_at=now() WHERE account_id=$1 AND id<>$2 AND revoked_at IS NULL',[auth.accountId,auth.sessionId]);
    }

    await client.query(
      `UPDATE customers
       SET display_name = COALESCE($3, display_name),
           contact_name = COALESCE($3, contact_name),
           email = COALESCE($4, email),
           phone = COALESCE($5, phone),
           preferred_contact_method = COALESCE($6, preferred_contact_method),
           notify_service_confirmations = COALESCE($7, notify_service_confirmations),
           notify_schedule_changes = COALESCE($8, notify_schedule_changes),
           notify_weather_updates = COALESCE($9, notify_weather_updates),
           notify_marketing = COALESCE($10, notify_marketing),
           sms_transactional_consent = COALESCE($11, sms_transactional_consent),
           sms_transactional_consent_at = CASE
             WHEN $11 IS TRUE AND sms_transactional_consent IS FALSE THEN now()
             WHEN $11 IS FALSE THEN NULL
             ELSE sms_transactional_consent_at
           END,
           sms_transactional_consent_source = CASE
             WHEN $11 IS TRUE AND sms_transactional_consent IS FALSE THEN 'customer_profile'
             WHEN $11 IS FALSE THEN NULL
             ELSE sms_transactional_consent_source
           END
       WHERE id = $1 AND business_unit_id = $2 AND status = 'active'`,
      [
        auth.customerId,
        auth.businessUnitId,
        input.displayName ?? null,
        email ?? null,
        input.phone ?? null,
        preferredContactMethod,
        input.notifications?.serviceConfirmations ?? null,
        input.notifications?.scheduleChanges ?? null,
        input.notifications?.weatherUpdates ?? null,
        input.notifications?.marketing ?? null,
        input.smsConsent ?? null,
      ]
    );

    const profile = await readProfileWithClient(auth, client);
    await client.query('COMMIT');
    return mapProfile(profile, auth);
  } catch (error: unknown) {
    await client.query('ROLLBACK');
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      throw new HttpError(409, 'CUSTOMER_EMAIL_EXISTS', 'That email address is already used by another customer account.');
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function changeCustomerPassword(auth: CustomerAuthContext, input: PasswordChange) {
  const result = await pool.query<{ password_hash: string }>(
    `SELECT password_hash
     FROM customer_portal_accounts
     WHERE id = $1 AND business_unit_id = $2 AND customer_id = $3 AND status = 'active'`,
    [auth.accountId, auth.businessUnitId, auth.customerId]
  );
  const account = result.rows[0];
  if (!account) throw new HttpError(404, 'CUSTOMER_ACCOUNT_NOT_FOUND', 'The customer account no longer exists.');

  if (!(await verifyPassword(input.currentPassword, account.password_hash))) {
    throw new HttpError(401, 'CURRENT_PASSWORD_INVALID', 'The current password is incorrect.');
  }

  const newHash = await hashPassword(input.newPassword);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE customer_portal_accounts
       SET password_hash = $2
       WHERE id = $1`,
      [auth.accountId, newHash]
    );
    await client.query(
      `UPDATE customer_portal_sessions
       SET revoked_at = COALESCE(revoked_at, now())
       WHERE account_id = $1 AND id <> $2 AND revoked_at IS NULL`,
      [auth.accountId, auth.sessionId]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  return { changed: true };
}
