import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  APP_ORIGIN: z.url().default('http://localhost:5173').transform((v) => new URL(v).origin),
  DB_HOST: z.string().default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().default(3306),
  DB_USER: z.string().default('ashlar'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().default('medval_db'),
  DB_SSL: bool.default(false),
  APP_UTC_OFFSET: z.string().regex(/^[+-]\d{2}:\d{2}$/).default('+05:30'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  ORIGIN_SECRET: z.string().default(''),
  DATA_ENCRYPTION_KEY: z.string().default('').transform((v, ctx) => {
    if (!v) return null;
    const key = Buffer.from(v, 'base64');
    if (key.length === 32) return key;
    ctx.addIssue({ code: 'custom', message: 'must be 32 random bytes in base64 (openssl rand -base64 32)' });
    return z.NEVER;
  }),
  REQUIRE_ADMIN_2FA: bool.optional(),
  FILE_STORE: z.enum(['disk', 'database']).default('disk'),
  UPLOAD_DIR: z.string().default('./data/uploads'),
  LEGACY_UPLOAD_DIRS: z.string().default(''),
  SESSION_IDLE_MINUTES: z.coerce.number().positive().default(30),
  SESSION_MAX_HOURS: z.coerce.number().positive().default(12),
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  RESEND_API_KEY: z.string().default(''),
  MAIL_FROM: z.string().default(''),
}).superRefine((env, ctx) => {
  if (env.NODE_ENV !== 'production') return;
  // Fail at boot rather than run a medical system with an unsafe configuration.
  if (!env.APP_ORIGIN.startsWith('https://')) ctx.addIssue({ code: 'custom', path: ['APP_ORIGIN'], message: 'must be https:// in production' });
  if (!env.DB_PASSWORD) ctx.addIssue({ code: 'custom', path: ['DB_PASSWORD'], message: 'is required in production' });
  if (env.ORIGIN_SECRET.length < 32) ctx.addIssue({ code: 'custom', path: ['ORIGIN_SECRET'], message: 'of at least 32 characters is required in production' });
  if (!env.DATA_ENCRYPTION_KEY) ctx.addIssue({ code: 'custom', path: ['DATA_ENCRYPTION_KEY'], message: 'is required in production' });
  if (/(^|\.)root$/.test(env.DB_USER)) ctx.addIssue({ code: 'custom', path: ['DB_USER'], message: 'must not be root in production' });
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid configuration:');
  for (const issue of parsed.error.issues) console.error(`  ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}
const env = parsed.data;
const fromRoot = (p) => path.resolve(serverRoot, p);

export const config = {
  ...env,
  isProduction: env.NODE_ENV === 'production',
  uploadDir: fromRoot(env.UPLOAD_DIR),
  legacyUploadDirs: env.LEGACY_UPLOAD_DIRS.split(',').map((s) => s.trim()).filter(Boolean).map(fromRoot),
  requireAdmin2fa: env.REQUIRE_ADMIN_2FA ?? env.NODE_ENV === 'production',
};
