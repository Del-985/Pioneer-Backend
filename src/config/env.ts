import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PAYROLL_2027_APPROVAL_ENABLED: z.enum(['true','false']).default('false').transform(value=>value==='true'),
  PAYROLL_2027_REVIEW_ENABLED: z.enum(['true','false']).default('false').transform(value=>value==='true'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().max(65535).default(3000),
  DATABASE_URL: z.string().min(1),
  DATABASE_SSL: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  CORS_ORIGINS: z.string().default(''),
  BOOKKEEPING_UPLOAD_MAX_BYTES: z.coerce.number().int().min(1024).max(25 * 1024 * 1024).default(15 * 1024 * 1024),
  BOOKKEEPING_UPLOAD_QUOTA_BYTES: z.coerce.number().int().min(1024 * 1024).max(Number.MAX_SAFE_INTEGER).default(5 * 1024 * 1024 * 1024),
  SCRYPT_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(1),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  SESSION_COOKIE_NAME: z.string().trim().min(1).max(100).default('pioneer_session'),
  CUSTOMER_SESSION_COOKIE_NAME: z.string().trim().min(1).max(100).default('pioneer_customer_session'),
  SESSION_COOKIE_DOMAIN: z.string().trim().min(1).optional(),
  BOOTSTRAP_ADMIN_EMAIL: z.string().trim().email().optional(),
  BOOTSTRAP_ADMIN_NAME: z.string().trim().min(1).max(120).optional(),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().min(12).max(200).optional(),
  SMTP_HOST: z.string().trim().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().positive().max(65535).default(587),
  SMTP_SECURE: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().trim().min(1).max(320).optional(),
  PASSWORD_RESET_URL: z.string().url().optional(),
  EMPLOYEE_PASSWORD_RESET_URL: z.string().url().optional(),
  NOTIFICATION_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(25),
  TEXTBEE_API_BASE_URL: z.string().url().default('https://api.textbee.dev/api/v1'),
  TEXTBEE_API_KEY: z.string().trim().min(1).optional(),
  TEXTBEE_DEVICE_ID: z.string().trim().min(1).max(160).optional(),
  TEXTBEE_SIM_SUBSCRIPTION_ID: z.coerce.number().int().min(0).optional(),
  TEXTBEE_WEBHOOK_SECRET: z.string().min(1).optional(),
  OBJECT_STORAGE_ENDPOINT: z.string().url().optional(),
  OBJECT_STORAGE_REGION: z.string().trim().min(1).default('auto'),
  OBJECT_STORAGE_BUCKET: z.string().trim().min(1).optional(),
  OBJECT_STORAGE_ACCESS_KEY_ID: z.string().trim().min(1).optional(),
  OBJECT_STORAGE_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  OBJECT_STORAGE_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  OBJECT_STORAGE_PRESIGN_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
}).superRefine((value, ctx) => {
  if (value.SMTP_HOST && !value.SMTP_FROM) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['SMTP_FROM'], message: 'SMTP_FROM is required when SMTP_HOST is configured.' });
  }
  if ((value.SMTP_USER && !value.SMTP_PASSWORD) || (!value.SMTP_USER && value.SMTP_PASSWORD)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['SMTP_PASSWORD'], message: 'SMTP_USER and SMTP_PASSWORD must be configured together.' });
  }

  if ((value.TEXTBEE_DEVICE_ID || value.TEXTBEE_SIM_SUBSCRIPTION_ID !== undefined) && !value.TEXTBEE_API_KEY) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['TEXTBEE_API_KEY'], message: 'TEXTBEE_API_KEY is required when a TextBee device or SIM is configured.' });
  }

  const storageConfigured = Boolean(
    value.OBJECT_STORAGE_ENDPOINT ||
    value.OBJECT_STORAGE_BUCKET ||
    value.OBJECT_STORAGE_ACCESS_KEY_ID ||
    value.OBJECT_STORAGE_SECRET_ACCESS_KEY
  );
  if (storageConfigured) {
    if (!value.OBJECT_STORAGE_BUCKET) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['OBJECT_STORAGE_BUCKET'], message: 'OBJECT_STORAGE_BUCKET is required when object storage is configured.' });
    if (!value.OBJECT_STORAGE_ACCESS_KEY_ID) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['OBJECT_STORAGE_ACCESS_KEY_ID'], message: 'OBJECT_STORAGE_ACCESS_KEY_ID is required when object storage is configured.' });
    if (!value.OBJECT_STORAGE_SECRET_ACCESS_KEY) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['OBJECT_STORAGE_SECRET_ACCESS_KEY'], message: 'OBJECT_STORAGE_SECRET_ACCESS_KEY is required when object storage is configured.' });
  }
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const builtInCorsOrigins = [
  'https://pioneerlegacyworks.com',
  'https://www.pioneerlegacyworks.com',
  'https://pioneeroutdoorservices.com',
  'https://www.pioneeroutdoorservices.com',
  'https://customer.pioneeroutdoorservices.com',
  'https://employee.pioneeroutdoorservices.com',
  'https://customers.pioneeroutdoorservices.com',
  'https://admin.pioneerlegacyworks.com',
  'https://books.pioneerlegacyworks.com',
  'https://customers.pioneerlegacyworks.com',
  'https://employees.pioneerlegacyworks.com',
];

export const env = {
  ...parsed.data,
  corsOrigins: Array.from(new Set([
    ...parsed.data.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter((origin) => {
      if (!origin) return false;
      if (parsed.data.NODE_ENV !== 'production') return true;
      try { const url = new URL(origin); return url.protocol === 'https:' && url.origin === origin && !['localhost', '127.0.0.1', 'del-985.github.io'].includes(url.hostname); } catch { return false; }
    }),
    ...(parsed.data.NODE_ENV === 'production' ? [] : ['http://localhost:5173']),
    ...builtInCorsOrigins,
  ])),
};
