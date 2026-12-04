import { afterEach, describe, expect, it } from 'vitest';
import { createTestServer, registerUser, type TestContext } from './helpers.js';

function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
}

describe('AI-Friendly Direct HTTP API, HTTP Basic Auth, Personal API Keys & /llms.txt', () => {
  const contexts: TestContext[] = [];

  async function setup(): Promise<TestContext> {
    const ctx = await createTestServer();
    contexts.push(ctx);
    return ctx;
  }

  afterEach(async () => {
    while (contexts.length > 0) {
      await contexts.pop()!.cleanup();
    }
  });

  it('serves public Markdown AI documentation on GET /llms.txt and GET /api/ai/docs without middle dots', async () => {
    const { server } = await setup();

    for (const url of ['/llms.txt', '/api/ai/docs']) {
      const res = await server.app.inject({
        method: 'GET',
        url,
        headers: { host: 'bookisle.local:3480' },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/markdown');
      expect(res.body).toContain('http://bookisle.local:3480');
      expect(res.body).toContain('/api/ai/context');
      expect(res.body).toContain('/api/ai/record');
      expect(res.body).toContain('/api/ai/summary');
      expect(res.body).toContain('/api/ai/settle');
      expect(res.body).toContain('X-API-Key');
      expect(res.body).toContain('curl -u');
      expect(res.body).not.toMatch(/[\u00B7\u30FB]/);
    }
  });

  it('supports HTTP Basic Auth (including passwords containing colons) and rejects invalid credentials', async () => {
    const { server } = await setup();

    const user = await registerUser(server, {
      username: 'ai_basic',
      email: 'ai_basic@example.com',
      displayName: '林晚秋',
      password: 'Pass:With:Colons!123',
    });

    // Valid Basic Auth with username on /api/ai/context and /api/auth/me
    const ctxRes = await server.app.inject({
      method: 'GET',
      url: '/api/ai/context',
      headers: { authorization: basicAuthHeader('ai_basic', 'Pass:With:Colons!123') },
    });
    expect(ctxRes.statusCode).toBe(200);
    expect(ctxRes.json().user.id).toBe(user.user.id);

    const meRes = await server.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: basicAuthHeader('ai_basic@example.com', 'Pass:With:Colons!123') },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.username).toBe('ai_basic');

    // Wrong password -> 401
    const badPwd = await server.app.inject({
      method: 'GET',
      url: '/api/ai/context',
      headers: { authorization: basicAuthHeader('ai_basic', 'WrongPassword') },
    });
    expect(badPwd.statusCode).toBe(401);

    // Unknown user -> 401
    const badUser = await server.app.inject({
      method: 'GET',
      url: '/api/ai/context',
      headers: { authorization: basicAuthHeader('nobody', 'Pass:With:Colons!123') },
    });
    expect(badUser.statusCode).toBe(401);
  });

  it('manages Personal API Keys (create, X-API-Key, Bearer, list without secret leak, revoke)', async () => {
    const { server } = await setup();

    const alice = await registerUser(server, {
      username: 'key_alice',
      displayName: 'Alice',
      password: 'Password123!',
    });
    const bob = await registerUser(server, {
      username: 'key_bob',
      displayName: 'Bob',
      password: 'Password123!',
    });

    const authAlice = { authorization: `Bearer ${alice.token}` };

    // Create key
    const createRes = await server.app.inject({
      method: 'POST',
      url: '/api/auth/api-keys',
      headers: authAlice,
      payload: { name: 'ChatGPT 助手' },
    });
    expect(createRes.statusCode).toBe(201);
    const { apiKey, secret } = createRes.json();
    expect(secret).toMatch(/^bk_[0-9a-f]{48}$/);
    expect(apiKey.name).toBe('ChatGPT 助手');
    expect(apiKey.keyPrefix).toBe(`${secret.slice(0, 12)}...`);
    expect(apiKey.lastUsedAt).toBeNull();

    // Auth via X-API-Key
    const viaHeader = await server.app.inject({
      method: 'GET',
      url: '/api/ai/context',
      headers: { 'x-api-key': secret },
    });
    expect(viaHeader.statusCode).toBe(200);
    expect(viaHeader.json().user.id).toBe(alice.user.id);

    // Auth via Authorization: Bearer bk_...
    const viaBearer = await server.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(viaBearer.statusCode).toBe(200);
    expect(viaBearer.json().user.id).toBe(alice.user.id);

    // List active keys -> lastUsedAt populated, secret/hash NEVER exposed
    const listRes = await server.app.inject({
      method: 'GET',
      url: '/api/auth/api-keys',
      headers: authAlice,
    });
    expect(listRes.statusCode).toBe(200);
    const listed = listRes.json().apiKeys;
    expect(listed).toHaveLength(1);
    expect(listed[0].id).toBe(apiKey.id);
    expect(listed[0].lastUsedAt).toBeTruthy();
    expect(JSON.stringify(listed)).not.toContain(secret);
    expect(listed[0].keyHash).toBeUndefined();

    // Bob cannot revoke Alice's key -> 404
    const bobRevoke = await server.app.inject({
      method: 'DELETE',
      url: `/api/auth/api-keys/${apiKey.id}`,
      headers: { authorization: `Bearer ${bob.token}` },
    });
    expect(bobRevoke.statusCode).toBe(404);

    // Alice revokes key -> immediately rejected with 401
    const revokeRes = await server.app.inject({
      method: 'DELETE',
      url: `/api/auth/api-keys/${apiKey.id}`,
      headers: authAlice,
    });
    expect(revokeRes.statusCode).toBe(200);
    expect(revokeRes.json()).toEqual({ ok: true, id: apiKey.id });

    const afterRevokeX = await server.app.inject({
      method: 'GET',
      url: '/api/ai/context',
      headers: { 'x-api-key': secret },
    });
    expect(afterRevokeX.statusCode).toBe(401);

    const afterRevokeBearer = await server.app.inject({
      method: 'GET',
      url: '/api/ai/context',
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(afterRevokeBearer.statusCode).toBe(401);

    const listAfter = await server.app.inject({
      method: 'GET',
      url: '/api/auth/api-keys',
      headers: authAlice,
    });
    expect(listAfter.json().apiKeys).toEqual([]);
  });

  it('records all split modes + income split via /api/ai/record, summarizes via /api/ai/summary, settles partial + auto-full via /api/ai/settle, and enforces RBAC & isolation', async () => {
    const { server } = await setup();

    const owner = await registerUser(server, {
      username: 'roommate_a',
      displayName: '林晚秋',
      password: 'Password123!',
    });
    const viewer = await registerUser(server, {
      username: 'roommate_viewer',
      displayName: '只读访客',
      password: 'Password123!',
    });
    const outsider = await registerUser(server, {
      username: 'ai_outsider',
      displayName: '外人',
      password: 'Password123!',
    });

    const ownerBasic = { authorization: basicAuthHeader('roommate_a', 'Password123!') };

    // Create a collaborative multi-member ledger with 3 members
    const ledgerCreate = (
      await server.app.inject({
        method: 'POST',
        url: '/api/ledgers',
        headers: ownerBasic,
        payload: { name: '合租公寓 AA账本', type: 'family' },
      })
    ).json();
    const ledgerId = ledgerCreate.ledger.id;

    await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/members`,
      headers: ownerBasic,
      payload: { displayName: '林知夏', role: 'editor' },
    });
    await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/members`,
      headers: ownerBasic,
      payload: { displayName: '陈景行', role: 'editor' },
    });

    // Invite viewer user as viewer role
    const inviteCode = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/invites`,
        headers: ownerBasic,
        payload: { role: 'viewer' },
      })
    ).json().invite.code;

    await server.app.inject({
      method: 'POST',
      url: `/api/invites/${inviteCode}/join`,
      headers: { authorization: `Bearer ${viewer.token}` },
    });

    // Create personal API key for owner
    const { secret: ownerKey } = (
      await server.app.inject({
        method: 'POST',
        url: '/api/auth/api-keys',
        headers: ownerBasic,
        payload: { name: 'OpenClaw' },
      })
    ).json();
    const apiKeyHeader = { 'x-api-key': ownerKey };

    // 1. Context discovery prefers the collaborative ledger cleanly
    const ctxRes = await server.app.inject({
      method: 'GET',
      url: '/api/ai/context',
      headers: apiKeyHeader,
    });
    expect(ctxRes.statusCode).toBe(200);
    const ctxBody = ctxRes.json();
    expect(ctxBody.activeLedger.id).toBe(ledgerId);
    expect(ctxBody.activeLedger.members.some((m: any) => m.isMe && m.name === '林晚秋')).toBe(true);
    expect(ctxBody.activeLedger.categories.expense).toContain('餐饮美食');

    // 2. Equal split: ¥4,800 rent split equally among 3 specified roommates (using "我" alias)
    const rentRes = await server.app.inject({
      method: 'POST',
      url: '/api/ai/record',
      headers: apiKeyHeader,
      payload: {
        ledger: '合租公寓 AA账本',
        type: 'expense',
        amount: '4800',
        category: '住宿旅行',
        account: '银行卡',
        date: '2026-12-01',
        tags: ['房租', '固定'],
        note: '十二月房租',
        aa: {
          mode: 'equal',
          payer: '我',
          participants: ['我', '林知夏', '陈景行'],
        },
      },
    });
    expect(rentRes.statusCode).toBe(201);
    const rentBody = rentRes.json();
    expect(rentBody.ok).toBe(true);
    expect(rentBody.transaction.amountYuan).toBe('4800.00');
    expect(rentBody.splitSummary.mode).toBe('equal');
    expect(rentBody.splitSummary.participants.map((p: any) => p.shareYuan)).toEqual([
      '1600.00',
      '1600.00',
      '1600.00',
    ]);

    // 3. Multi-payer ¥100 / 3 with exact +¥0.01 Largest Remainder transparency
    const coffeeRes = await server.app.inject({
      method: 'POST',
      url: '/api/ai/record',
      headers: apiKeyHeader,
      payload: {
        ledger: ledgerId,
        type: 'expense',
        amount: 100,
        category: '餐饮美食',
        date: '2026-12-02',
        note: '三人咖啡',
        aa: {
          mode: 'equal',
          payers: [
            { name: 'me', amount: '60' },
            { name: '陈景行', amount: '40' },
          ],
          participants: ['self', '林知夏', '陈景行'],
        },
      },
    });
    expect(coffeeRes.statusCode).toBe(201);
    expect(coffeeRes.json().splitSummary.remainderYuan).toBe('0.01');
    expect(coffeeRes.json().splitSummary.remainderRecipients).toHaveLength(1);
    const coffeeShares = coffeeRes
      .json()
      .splitSummary.participants.map((p: any) => p.shareYuan)
      .sort();
    expect(coffeeShares).toEqual(['33.33', '33.33', '33.34']);

    // 4. Percentage split (40% / 60%)
    const pctRes = await server.app.inject({
      method: 'POST',
      url: '/api/ai/record',
      headers: apiKeyHeader,
      payload: {
        ledger: ledgerId,
        type: 'expense',
        amount: '200',
        category: '居家日用',
        date: '2026-12-03',
        note: '水电费',
        aa: {
          mode: 'percentage',
          payer: '林知夏',
          participants: [
            { name: '我', percent: '40%' },
            { name: '林知夏', percent: 60 },
          ],
        },
      },
    });
    expect(pctRes.statusCode).toBe(201);
    expect(pctRes.json().splitSummary.participants.map((p: any) => p.shareYuan)).toEqual(['80.00', '120.00']);

    // 5. Shares split (2:1)
    const sharesRes = await server.app.inject({
      method: 'POST',
      url: '/api/ai/record',
      headers: apiKeyHeader,
      payload: {
        ledger: ledgerId,
        type: 'expense',
        amount: '300',
        category: '餐饮美食',
        date: '2026-12-04',
        note: '火锅聚餐',
        aa: {
          mode: 'shares',
          payer: '陈景行',
          participants: [
            { name: '我', shares: 2 },
            { name: '陈景行', shares: 1 },
          ],
        },
      },
    });
    expect(sharesRes.statusCode).toBe(201);
    expect(sharesRes.json().splitSummary.participants.map((p: any) => p.shareYuan)).toEqual(['200.00', '100.00']);

    // 6. Exact split
    const exactRes = await server.app.inject({
      method: 'POST',
      url: '/api/ai/record',
      headers: apiKeyHeader,
      payload: {
        ledger: ledgerId,
        type: 'expense',
        amount: '150',
        category: '购物消费',
        date: '2026-12-05',
        note: '超市合买',
        aa: {
          mode: 'exact',
          payer: '我',
          participants: [
            { name: '我', amount: '90' },
            { name: '林知夏', amount: '60' },
          ],
        },
      },
    });
    expect(exactRes.statusCode).toBe(201);

    // 7. Income split (¥90 rebate received by 林晚秋, shared equally among 3)
    const incomeRes = await server.app.inject({
      method: 'POST',
      url: '/api/ai/record',
      headers: apiKeyHeader,
      payload: {
        ledger: ledgerId,
        type: 'income',
        amount: '90',
        category: '退款返现',
        date: '2026-12-06',
        note: '团购返现',
        aa: {
          mode: 'equal',
          payer: '我',
          participants: ['我', '林知夏', '陈景行'],
        },
      },
    });
    expect(incomeRes.statusCode).toBe(201);
    expect(incomeRes.json().splitSummary.direction).toBe('income');

    // Helpful 400 when unknown member name is given
    const unknownMemberRes = await server.app.inject({
      method: 'POST',
      url: '/api/ai/record',
      headers: apiKeyHeader,
      payload: {
        ledger: ledgerId,
        amount: '50',
        aa: { mode: 'equal', payer: '不存在的人' },
      },
    });
    expect(unknownMemberRes.statusCode).toBe(400);
    expect(unknownMemberRes.json().error.message).toContain('林知夏');

    // 8. Query summary via /api/ai/summary
    const sumRes = await server.app.inject({
      method: 'GET',
      url: `/api/ai/summary?ledger=${ledgerId}&month=2026-12&limit=10`,
      headers: apiKeyHeader,
    });
    expect(sumRes.statusCode).toBe(200);
    const sumBody = sumRes.json();
    expect(sumBody.period).toBe('2026-12');
    expect(sumBody.totals.expenseYuan).toBe('5550.00');
    expect(sumBody.totals.incomeYuan).toBe('90.00');
    expect(sumBody.totals.count).toBe(6);
    expect(sumBody.simplifiedDebts.length).toBeGreaterThanOrEqual(1);

    // 9. Settle via /api/ai/settle: partial first, then auto-full for all remaining simplified debts
    const firstDebt = sumBody.simplifiedDebts[0];
    const partialRes = await server.app.inject({
      method: 'POST',
      url: '/api/ai/settle',
      headers: apiKeyHeader,
      payload: {
        ledger: ledgerId,
        from: firstDebt.from,
        to: firstDebt.to,
        amount: '100',
        note: '先转100',
      },
    });
    expect(partialRes.statusCode).toBe(201);
    expect(partialRes.json().settlement.amountYuan).toBe('100.00');

    // Auto-full settle every remaining simplified debt by omitting `amount`
    let remaining = partialRes.json().remainingDebts as Array<{ from: string; to: string; amountYuan: string }>;
    expect(remaining.length).toBeGreaterThanOrEqual(1);
    while (remaining.length > 0) {
      const next = remaining[0];
      const fullRes = await server.app.inject({
        method: 'POST',
        url: '/api/ai/settle',
        headers: apiKeyHeader,
        payload: {
          ledger: ledgerId,
          from: next.from,
          to: next.to,
          note: '一键全额结清',
        },
      });
      expect(fullRes.statusCode).toBe(201);
      expect(fullRes.json().settlement.amountYuan).toBe(next.amountYuan);
      remaining = fullRes.json().remainingDebts;
    }
    expect(remaining).toEqual([]);

    // Omitting amount when already settled returns clean 400 NO_MATCHING_DEBT
    const noDebtRes = await server.app.inject({
      method: 'POST',
      url: '/api/ai/settle',
      headers: apiKeyHeader,
      payload: {
        ledger: ledgerId,
        from: '林知夏',
        to: '我',
      },
    });
    expect(noDebtRes.statusCode).toBe(400);
    expect(noDebtRes.json().error.code).toBe('NO_MATCHING_DEBT');

    // 10. RBAC: viewer can read /api/ai/context & /api/ai/summary, CANNOT POST /api/ai/record or /api/ai/settle (403)
    const viewerBasic = { authorization: basicAuthHeader('roommate_viewer', 'Password123!') };
    expect(
      (
        await server.app.inject({
          method: 'GET',
          url: `/api/ai/summary?ledger=${ledgerId}`,
          headers: viewerBasic,
        })
      ).statusCode
    ).toBe(200);

    expect(
      (
        await server.app.inject({
          method: 'POST',
          url: '/api/ai/record',
          headers: viewerBasic,
          payload: { ledger: ledgerId, amount: '10', note: 'viewer blocked' },
        })
      ).statusCode
    ).toBe(403);

    expect(
      (
        await server.app.inject({
          method: 'POST',
          url: '/api/ai/settle',
          headers: viewerBasic,
          payload: { ledger: ledgerId, from: '林知夏', to: '陈景行', amount: '10' },
        })
      ).statusCode
    ).toBe(403);

    // 11. Cross-ledger isolation: outsider passing ledgerId gets 403
    const outsiderBasic = { authorization: basicAuthHeader('ai_outsider', 'Password123!') };
    expect(
      (
        await server.app.inject({
          method: 'GET',
          url: `/api/ai/context?ledger=${ledgerId}`,
          headers: outsiderBasic,
        })
      ).statusCode
    ).toBe(403);

    expect(
      (
        await server.app.inject({
          method: 'POST',
          url: '/api/ai/record',
          headers: outsiderBasic,
          payload: { ledger: ledgerId, amount: '10' },
        })
      ).statusCode
    ).toBe(403);
  });

  it('broadcasts live SSE transaction.created event when POST /api/ai/record is called via Basic Auth', async () => {
    const { server } = await setup();
    const user = await registerUser(server, {
      username: 'ai_sse_user',
      displayName: 'SSE测试',
      password: 'Password123!',
    });

    const address = await server.app.listen({ host: '127.0.0.1', port: 0 });
    const ac = new AbortController();

    const sseRes = await fetch(`${address}/api/ledgers/${user.defaultLedger.id}/events`, {
      headers: { authorization: `Bearer ${user.token}` },
      signal: ac.signal,
    });
    expect(sseRes.status).toBe(200);

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    async function readUntil(substring: string, timeoutMs = 4000): Promise<string> {
      const deadline = Date.now() + timeoutMs;
      while (!buffer.includes(substring)) {
        if (Date.now() > deadline) {
          throw new Error(`Timed out waiting for "${substring}" in SSE stream: ${buffer}`);
        }
        const chunk = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('SSE read timeout')), timeoutMs)),
        ]);
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
      }
      return buffer;
    }

    try {
      await readUntil('event: connected');

      const recordRes = await fetch(`${address}/api/ai/record`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: basicAuthHeader('ai_sse_user', 'Password123!'),
        },
        body: JSON.stringify({
          amount: '68.50',
          category: '餐饮美食',
          note: 'AI_LIVE_SSE_PUSH',
        }),
      });
      expect(recordRes.status).toBe(201);

      await readUntil('event: transaction.created');
      expect(buffer).toContain('AI_LIVE_SSE_PUSH');
    } finally {
      ac.abort();
      reader.releaseLock();
    }
  });
});
