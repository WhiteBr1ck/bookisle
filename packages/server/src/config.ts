import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface ServerConfig {
  port: number;
  host: string;
  dataDir: string;
  dbPath: string;
  uploadsDir: string;
  sessionSecret: string;
  webDistDir: string;
  sessionTtlDays: number;
  cookieSecure: boolean;
  enableRecurringScheduler: boolean;
  recurringIntervalMs: number;
  sseHeartbeatMs: number;
  allowRegistration: boolean;
  adminUsername: string | null;
  adminPassword: string | null;
  adminDisplayName: string;
}

export interface ConfigOverrides {
  port?: number;
  host?: string;
  dataDir?: string;
  sessionSecret?: string;
  webDistDir?: string;
  sessionTtlDays?: number;
  cookieSecure?: boolean;
  enableRecurringScheduler?: boolean;
  recurringIntervalMs?: number;
  sseHeartbeatMs?: number;
  allowRegistration?: boolean;
  adminUsername?: string | null;
  adminPassword?: string | null;
  adminDisplayName?: string;
}

function parseBooleanEnv(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined || raw.trim() === '') {
    return defaultValue;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === 'off') {
    return false;
  }
  if (normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'on') {
    return true;
  }
  return defaultValue;
}

function resolveSessionSecret(dataDir: string, explicit?: string): string {
  const envVal = (explicit ?? process.env.SESSION_SECRET ?? '').trim();
  if (envVal.length >= 16) {
    return envVal;
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const secretPath = path.join(dataDir, '.secret');
  if (fs.existsSync(secretPath)) {
    const existing = fs.readFileSync(secretPath, 'utf8').trim();
    if (existing.length >= 16) {
      return existing;
    }
  }

  const generated = crypto.randomBytes(48).toString('hex');
  try {
    fs.writeFileSync(secretPath, `${generated}\n`, { mode: 0o600, flag: 'wx' });
    return generated;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EEXIST' && fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 16) {
        return existing;
      }
    }
    fs.writeFileSync(secretPath, `${generated}\n`, { mode: 0o600 });
    return generated;
  }
}

export function loadConfig(overrides: ConfigOverrides = {}): ServerConfig {
  const dataDir = path.resolve(overrides.dataDir ?? process.env.DATA_DIR ?? './data');
  fs.mkdirSync(dataDir, { recursive: true });

  const uploadsDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });

  const defaultWebDist = path.resolve(__dirname, '../../web/dist');
  const webDistDir = path.resolve(overrides.webDistDir ?? process.env.WEB_DIST_DIR ?? defaultWebDist);

  const port = overrides.port ?? Number(process.env.PORT ?? 3480);
  const host = overrides.host ?? process.env.HOST ?? '0.0.0.0';
  const sessionSecret = resolveSessionSecret(dataDir, overrides.sessionSecret);
  const cookieSecure = overrides.cookieSecure ?? process.env.COOKIE_SECURE === 'true';

  const allowRegistration =
    overrides.allowRegistration !== undefined
      ? overrides.allowRegistration
      : parseBooleanEnv(process.env.ALLOW_REGISTRATION, true);

  const rawAdminUsername =
    overrides.adminUsername !== undefined ? overrides.adminUsername : process.env.ADMIN_USERNAME;
  const adminUsername = rawAdminUsername && rawAdminUsername.trim() ? rawAdminUsername.trim().toLowerCase() : null;

  const rawAdminPassword =
    overrides.adminPassword !== undefined ? overrides.adminPassword : process.env.ADMIN_PASSWORD;
  const adminPassword = rawAdminPassword && rawAdminPassword.trim().length > 0 ? rawAdminPassword : null;

  const rawAdminDisplayName =
    overrides.adminDisplayName !== undefined ? overrides.adminDisplayName : process.env.ADMIN_DISPLAY_NAME;
  const adminDisplayName = rawAdminDisplayName?.trim() || '管理员';

  return {
    port: Number.isFinite(port) ? port : 3480,
    host,
    dataDir,
    dbPath: path.join(dataDir, 'bookisle.sqlite'),
    uploadsDir,
    sessionSecret,
    webDistDir,
    sessionTtlDays: overrides.sessionTtlDays ?? 30,
    cookieSecure,
    enableRecurringScheduler: overrides.enableRecurringScheduler ?? true,
    recurringIntervalMs: overrides.recurringIntervalMs ?? 60_000,
    sseHeartbeatMs: overrides.sseHeartbeatMs ?? 25_000,
    allowRegistration,
    adminUsername,
    adminPassword,
    adminDisplayName,
  };
}
