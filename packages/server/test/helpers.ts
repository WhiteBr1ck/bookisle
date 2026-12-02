import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp, type BookIsleServer } from '../src/app.js';

export interface TestContext {
  server: BookIsleServer;
  dataDir: string;
  cleanup: () => Promise<void>;
}

export async function createTestServer(): Promise<TestContext> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookisle-server-test-'));
  const server = await createApp({
    dataDir,
    enableRecurringScheduler: false,
    sseHeartbeatMs: 60_000,
    logger: false,
  });

  const cleanup = async () => {
    await server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  };

  return { server, dataDir, cleanup };
}

export async function registerUser(
  server: BookIsleServer,
  payload: { username: string; email?: string; displayName: string; password: string }
): Promise<{
  user: any;
  token: string;
  cookieHeader: string;
  defaultLedger: any;
}> {
  const res = await server.app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload,
  });
  if (res.statusCode !== 201) {
    throw new Error(`registerUser failed (${res.statusCode}): ${res.body}`);
  }
  const body = res.json();
  const setCookie = res.headers['set-cookie'];
  const rawCookie = Array.isArray(setCookie) ? setCookie[0] : (setCookie ?? '');
  const cookieHeader = rawCookie.split(';')[0];
  return {
    user: body.user,
    token: body.token,
    cookieHeader,
    defaultLedger: body.defaultLedger,
  };
}
