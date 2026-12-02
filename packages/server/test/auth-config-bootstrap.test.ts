import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type BookIsleServer } from '../src/app.js';

describe('Auth Config, Registration Toggle, and Default Admin Bootstrap', () => {
  const servers: BookIsleServer[] = [];
  const tempDirs: string[] = [];
  const savedEnv = {
    ALLOW_REGISTRATION: process.env.ALLOW_REGISTRATION,
    ADMIN_USERNAME: process.env.ADMIN_USERNAME,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    ADMIN_DISPLAY_NAME: process.env.ADMIN_DISPLAY_NAME,
  };

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop()!.close();
    }
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
    for (const [key, val] of Object.entries(savedEnv)) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  });

  function makeTempDataDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookisle-auth-cfg-'));
    tempDirs.push(dir);
    return dir;
  }

  it('exposes allowRegistration=true by default on public GET /api/auth/config', async () => {
    delete process.env.ALLOW_REGISTRATION;
    const dataDir = makeTempDataDir();
    const server = await createApp({ dataDir, enableRecurringScheduler: false, logger: false });
    servers.push(server);

    const cfgRes = await server.app.inject({ method: 'GET', url: '/api/auth/config' });
    expect(cfgRes.statusCode).toBe(200);
    expect(cfgRes.json()).toEqual({ allowRegistration: true });

    const regRes = await server.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'open_user', displayName: '开放注册用户', password: 'Password123!' },
    });
    expect(regRes.statusCode).toBe(201);
  });

  it('blocks registration with 403 REGISTRATION_DISABLED when ALLOW_REGISTRATION=false', async () => {
    process.env.ALLOW_REGISTRATION = 'false';
    const dataDir = makeTempDataDir();
    const server = await createApp({ dataDir, enableRecurringScheduler: false, logger: false });
    servers.push(server);

    const cfgRes = await server.app.inject({ method: 'GET', url: '/api/auth/config' });
    expect(cfgRes.statusCode).toBe(200);
    expect(cfgRes.json()).toEqual({ allowRegistration: false });

    const regRes = await server.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'blocked_user', displayName: '被拒绝用户', password: 'Password123!' },
    });
    expect(regRes.statusCode).toBe(403);
    expect(regRes.json()).toEqual({
      error: {
        code: 'REGISTRATION_DISABLED',
        message: '当前系统已关闭注册',
      },
    });
  });

  it('bootstraps default admin idempotently from env vars without overwriting password or duplicating ledgers on restart', async () => {
    process.env.ALLOW_REGISTRATION = '0';
    process.env.ADMIN_USERNAME = '  Admin ';
    process.env.ADMIN_PASSWORD = 'InitialAdminPass!2026';
    process.env.ADMIN_DISPLAY_NAME = '系统管理员';

    const dataDir = makeTempDataDir();

    // First boot: creates admin + default personal ledger
    const server1 = await createApp({ dataDir, enableRecurringScheduler: false, logger: false });
    servers.push(server1);

    expect(server1.config.allowRegistration).toBe(false);
    expect(server1.config.adminUsername).toBe('admin');

    const loginRes1 = await server1.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'ADMIN', password: 'InitialAdminPass!2026' },
    });
    expect(loginRes1.statusCode).toBe(200);
    const { user, token } = loginRes1.json();
    expect(user.username).toBe('admin');
    expect(user.displayName).toBe('系统管理员');

    const ledgersRes1 = await server1.app.inject({
      method: 'GET',
      url: '/api/ledgers',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(ledgersRes1.statusCode).toBe(200);
    expect(ledgersRes1.json().ledgers).toHaveLength(1);
    expect(ledgersRes1.json().ledgers[0].name).toBe('个人账本');

    // Close first instance
    await server1.close();
    servers.pop();

    // Second boot against same DATA_DIR with DIFFERENT ADMIN_PASSWORD -> must be strictly idempotent!
    process.env.ADMIN_PASSWORD = 'ChangedPasswordShouldBeIgnored!999';
    const server2 = await createApp({ dataDir, enableRecurringScheduler: false, logger: false });
    servers.push(server2);

    // Original password still works
    const loginOrig = await server2.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'InitialAdminPass!2026' },
    });
    expect(loginOrig.statusCode).toBe(200);

    // New password does NOT overwrite existing admin password
    const loginNew = await server2.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'ChangedPasswordShouldBeIgnored!999' },
    });
    expect(loginNew.statusCode).toBe(401);

    // Default ledger was NOT duplicated on restart
    const ledgersRes2 = await server2.app.inject({
      method: 'GET',
      url: '/api/ledgers',
      headers: { authorization: `Bearer ${loginOrig.json().token}` },
    });
    expect(ledgersRes2.statusCode).toBe(200);
    expect(ledgersRes2.json().ledgers).toHaveLength(1);
  });

  it('skips admin bootstrap when only ADMIN_USERNAME or only ADMIN_PASSWORD is provided', async () => {
    process.env.ADMIN_USERNAME = 'partial_admin';
    delete process.env.ADMIN_PASSWORD;

    const dataDir = makeTempDataDir();
    const server = await createApp({ dataDir, enableRecurringScheduler: false, logger: false });
    servers.push(server);

    const row = server.db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
    expect(Number(row.cnt)).toBe(0);
  });
});
