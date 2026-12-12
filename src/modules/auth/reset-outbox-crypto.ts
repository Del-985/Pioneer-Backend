import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function key(): Buffer {
  const configured = process.env.PASSWORD_RESET_OUTBOX_KEY;
  if (!configured && process.env.NODE_ENV === 'test') return Buffer.alloc(32, 42);
  if (!configured || !/^[a-fA-F0-9]{64}$/.test(configured)) {
    throw new Error('Password reset delivery encryption is not configured.');
  }
  return Buffer.from(configured, 'hex');
}
function aad(recipient: string, expiresAt: string, audience: string): Buffer {
  return Buffer.from(JSON.stringify(['pioneer-password-reset-v1', recipient, expiresAt, audience]));
}
export function sealResetToken(token: string, recipient: string, expiresAt: string, audience: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(aad(recipient, expiresAt, audience));
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map(part => part.toString('base64url')).join('.');
}
export function openResetToken(envelope: unknown, recipient: string, expiresAt: unknown, audience: unknown): string {
  if (typeof envelope !== 'string' || typeof expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now() ||
      (audience !== 'admin' && audience !== 'employee')) {
    throw new Error('Password reset delivery credential is unavailable or expired.');
  }
  try {
    const parts = envelope.split('.');
    if (parts.length !== 3 || !parts.every(part => /^[A-Za-z0-9_-]+$/.test(part))) throw Error();
    const [iv, tag, encrypted] = parts.map(part => Buffer.from(part, 'base64url'));
    if (iv?.length !== 12 || tag?.length !== 16 || encrypted?.length !== 43) throw Error();
    const decipher = createDecipheriv('aes-256-gcm', key(), iv, { authTagLength: 16 });
    decipher.setAAD(aad(recipient, expiresAt, audience));
    decipher.setAuthTag(tag);
    const token = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw Error();
    return token;
  } catch {
    throw new Error('Password reset delivery credential could not be authenticated.');
  }
}
