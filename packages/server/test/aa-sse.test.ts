import { afterEach, describe, expect, it } from 'vitest';
import { createTestServer, registerUser, type TestContext } from './helpers.js';

describe('AA Split Engine Integration, Settlement & Trace, Real-Time SSE, and Audit Logs', () => {
  const contexts: TestContext[] = [];

  async function setup(): Promise<TestContext> {
    const ctx = await createTestServer();
    contexts.push(ctx);
    return ctx;
  }

  afterEach(async () => {
    while (contexts.length > 0) {
      const ctx = contexts.pop()!;
      await ctx.cleanup();
    }
  });

  it('computes all 4 split modes, income split, proportional refund, simplified debts, partial/full settlements & exact member trace', async () => {
    const { server } = await setup();
    const owner = await registerUser(server, {
      username: 'aa_owner',
      displayName: '林晚秋',
      password: 'Password123!',
    });
    const auth = { authorization: `Bearer ${owner.token}` };

    const ledgerRes = (
      await server.app.inject({
        method: 'POST',
        url: '/api/ledgers',
        headers: auth,
        payload: { name: '青海自驾 AA账本', type: 'travel' },
      })
    ).json();
    const ledgerId = ledgerRes.ledger.id;
    const mA = ledgerRes.member.id;

    const mB = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/members`,
        headers: auth,
        payload: { displayName: '陈景行', role: 'editor' },
      })
    ).json().member.id;

    const mC = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/members`,
        headers: auth,
        payload: { displayName: '周予安', role: 'editor' },
      })
    ).json().member.id;

    // 1. Multi-payer EQUAL split with ¥0.01 remainder (¥100.00 paid mA ¥60 + mB ¥40, split 3 ways)
    const tx1Res = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'expense',
        amountCents: 10_000,
        occurredAt: '2026-06-01T10:00:00.000Z',
        note: '高原咖啡',
        isSplit: true,
        splitMode: 'equal',
        payers: [
          { memberId: mA, amountCents: 6_000 },
          { memberId: mB, amountCents: 4_000 },
        ],
        participants: [{ memberId: mA }, { memberId: mB }, { memberId: mC }],
      },
    });
    expect(tx1Res.statusCode).toBe(201);
    const tx1 = tx1Res.json().transaction;
    expect(tx1.splitResult.remainderCents).toBe(1);
    expect(tx1.splitResult.remainderRecipients).toHaveLength(1);
    expect(tx1.splitResult.zeroSumCheck).toBe(0);
    const sharesSorted = tx1.splitResult.participants.map((p: any) => p.amountCents).sort((a: number, b: number) => b - a);
    expect(sharesSorted).toEqual([3334, 3333, 3333]);

    // 2. PERCENTAGE split (invalid sum rejected -> 400; valid sum accepted)
    const badPct = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'expense',
        amountCents: 20_000,
        isSplit: true,
        splitMode: 'percentage',
        payers: [{ memberId: mB, amountCents: 20_000 }],
        participants: [
          { memberId: mA, basisPoints: 5000 },
          { memberId: mB, basisPoints: 4000 },
        ],
      },
    });
    expect(badPct.statusCode).toBe(400);
    expect(badPct.json().error.code).toBe('PERCENTAGE_SUM_MISMATCH');

    const tx2Res = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'expense',
        amountCents: 20_000,
        occurredAt: '2026-06-01T14:00:00.000Z',
        note: '油费按比例分摊',
        isSplit: true,
        splitMode: 'percentage',
        payers: [{ memberId: mB, amountCents: 20_000 }],
        participants: [
          { memberId: mA, basisPoints: 5000 },
          { memberId: mB, basisPoints: 3000 },
          { memberId: mC, basisPoints: 2000 },
        ],
      },
    });
    expect(tx2Res.statusCode).toBe(201);

    // 3. SHARES split (¥300.00 paid by mC, shares 2:1:1)
    const tx3Res = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'expense',
        amountCents: 30_000,
        occurredAt: '2026-06-02T12:00:00.000Z',
        note: '手抓羊肉晚餐',
        isSplit: true,
        splitMode: 'shares',
        payers: [{ memberId: mC, amountCents: 30_000 }],
        participants: [
          { memberId: mA, shares: 2 },
          { memberId: mB, shares: 1 },
          { memberId: mC, shares: 1 },
        ],
      },
    });
    expect(tx3Res.statusCode).toBe(201);

    // 4. EXACT split (¥150.00 paid by mA)
    const tx4Res = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'expense',
        amountCents: 15_000,
        occurredAt: '2026-06-02T16:00:00.000Z',
        note: '门票精准分摊',
        isSplit: true,
        splitMode: 'exact',
        payers: [{ memberId: mA, amountCents: 15_000 }],
        participants: [
          { memberId: mA, exactCents: 5_000 },
          { memberId: mB, exactCents: 6_000 },
          { memberId: mC, exactCents: 4_000 },
        ],
      },
    });
    expect(tx4Res.statusCode).toBe(201);

    // 5. INCOME split (¥60.00 group cashback received by mA, split equally among 3)
    const tx5Res = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'income',
        amountCents: 6_000,
        occurredAt: '2026-06-03T10:00:00.000Z',
        note: '平台团购返现',
        isSplit: true,
        splitMode: 'equal',
        payers: [{ memberId: mA, amountCents: 6_000 }],
        participants: [{ memberId: mA }, { memberId: mB }, { memberId: mC }],
      },
    });
    expect(tx5Res.statusCode).toBe(201);
    expect(tx5Res.json().transaction.splitResult.direction).toBe('income');

    // 6. Proportional REFUND split linked to tx4 (¥30.00 refund received by mA)
    const tx6Res = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'refund',
        amountCents: 3_000,
        occurredAt: '2026-06-03T11:00:00.000Z',
        note: '门票退差价',
        relatedTransactionId: tx4Res.json().transaction.id,
        isSplit: true,
        proportionalRefund: true,
        payers: [{ memberId: mA, amountCents: 3_000 }],
      },
    });
    expect(tx6Res.statusCode).toBe(201);
    expect(tx6Res.json().transaction.splitResult.direction).toBe('income');
    // Proportional to 5000:6000:4000 -> 1000:1200:800
    expect(tx6Res.json().transaction.splitResult.participants.map((p: any) => p.amountCents)).toEqual([
      1000, 1200, 800,
    ]);

    // Check AA Summary before settlement
    const summary1 = (
      await server.app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}/aa/summary`, headers: auth })
    ).json();
    expect(summary1.balanced).toBe(true);
    expect(summary1.totalBalanceCheck).toBe(0);
    expect(summary1.stats.splitTransactionCount).toBe(6);

    // Verify member trace finalBalanceCents matches AA summary for EVERY member!
    for (const mBal of summary1.members) {
      const trace = (
        await server.app.inject({
          method: 'GET',
          url: `/api/ledgers/${ledgerId}/aa/trace/${mBal.memberId}`,
          headers: auth,
        })
      ).json();
      expect(trace.finalBalanceCents).toBe(mBal.netBalanceCents);
      expect(trace.items.length).toBe(6);
      const lastRunning = trace.items[trace.items.length - 1].runningBalanceCents;
      expect(lastRunning).toBe(mBal.netBalanceCents);
    }

    // Apply PARTIAL settlement on the first simplified debt
    expect(summary1.simplifiedDebts.length).toBeGreaterThan(0);
    const firstDebt = summary1.simplifiedDebts[0];
    const partialAmount = Math.max(1, Math.floor(firstDebt.amountCents / 2));

    const partialRes = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/settlements`,
      headers: auth,
      payload: {
        fromMemberId: firstDebt.fromMemberId,
        toMemberId: firstDebt.toMemberId,
        amountCents: partialAmount,
        settledAt: '2026-06-04T10:00:00.000Z',
        note: '先结一半',
      },
    });
    expect(partialRes.statusCode).toBe(201);
    const partialSettlementId = partialRes.json().settlement.id;

    const summaryAfterPartial = (
      await server.app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}/aa/summary`, headers: auth })
    ).json();
    expect(summaryAfterPartial.balanced).toBe(true);
    expect(summaryAfterPartial.totalBalanceCheck).toBe(0);
    expect(summaryAfterPartial.stats.totalReceivableCents).toBe(
      summary1.stats.totalReceivableCents - partialAmount
    );

    // Apply FULL settlements for all remaining simplified debts
    for (const edge of summaryAfterPartial.simplifiedDebts) {
      const sRes = await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/settlements`,
        headers: auth,
        payload: {
          fromMemberId: edge.fromMemberId,
          toMemberId: edge.toMemberId,
          amountCents: edge.amountCents,
          settledAt: '2026-06-05T10:00:00.000Z',
          note: '一键结清',
        },
      });
      expect(sRes.statusCode).toBe(201);
    }

    // Every member should now have netBalanceCents === 0!
    const summarySettled = (
      await server.app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}/aa/summary`, headers: auth })
    ).json();
    expect(summarySettled.balanced).toBe(true);
    expect(summarySettled.simplifiedDebts).toEqual([]);
    for (const m of summarySettled.members) {
      expect(m.netBalanceCents).toBe(0);
      const trace = (
        await server.app.inject({
          method: 'GET',
          url: `/api/ledgers/${ledgerId}/aa/trace/${m.memberId}`,
          headers: auth,
        })
      ).json();
      expect(trace.finalBalanceCents).toBe(0);
    }

    // Void the partial settlement -> balance restores cleanly
    const voidRes = await server.app.inject({
      method: 'DELETE',
      url: `/api/ledgers/${ledgerId}/settlements/${partialSettlementId}`,
      headers: auth,
    });
    expect(voidRes.statusCode).toBe(200);

    const summaryAfterVoid = (
      await server.app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}/aa/summary`, headers: auth })
    ).json();
    expect(summaryAfterVoid.balanced).toBe(true);
    expect(summaryAfterVoid.stats.totalReceivableCents).toBe(partialAmount);
  });

  it('broadcasts real-time SSE events per ledger without cross-ledger leakage and writes audit logs', async () => {
    const { server } = await setup();
    const alice = await registerUser(server, {
      username: 'sse_alice',
      displayName: 'Alice',
      password: 'Password123!',
    });
    const bob = await registerUser(server, {
      username: 'sse_bob',
      displayName: 'Bob',
      password: 'Password123!',
    });

    const address = await server.app.listen({ host: '127.0.0.1', port: 0 });
    const ac = new AbortController();

    const sseRes = await fetch(`${address}/api/ledgers/${alice.defaultLedger.id}/events`, {
      headers: {
        authorization: `Bearer ${alice.token}`,
      },
      signal: ac.signal,
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    async function readUntil(substring: string, timeoutMs = 4000): Promise<string> {
      const deadline = Date.now() + timeoutMs;
      while (!buffer.includes(substring)) {
        if (Date.now() > deadline) {
          throw new Error(`Timed out waiting for "${substring}" in SSE buffer: ${buffer}`);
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
      // 1. Initial connected frame arrives immediately
      await readUntil('event: connected');

      // 2. Bob creates a tx in Bob's ledger -> must NOT appear on Alice's stream
      await fetch(`${address}/api/ledgers/${bob.defaultLedger.id}/transactions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${bob.token}`,
        },
        body: JSON.stringify({ type: 'expense', amountCents: 999, note: 'BOB_SECRET_NOTE' }),
      });

      // 3. Alice creates a tx in Alice's ledger -> MUST appear on Alice's stream
      const txResp = await fetch(`${address}/api/ledgers/${alice.defaultLedger.id}/transactions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${alice.token}`,
        },
        body: JSON.stringify({ type: 'expense', amountCents: 4200, note: 'SSE_LIVE_TX' }),
      });
      expect(txResp.status).toBe(201);

      await readUntil('event: transaction.created');
      expect(buffer).toContain('SSE_LIVE_TX');
      expect(buffer).not.toContain('BOB_SECRET_NOTE');

      // 4. Audit log contains the transaction creation
      const logsResp = await fetch(`${address}/api/ledgers/${alice.defaultLedger.id}/audit-logs`, {
        headers: { authorization: `Bearer ${alice.token}` },
      });
      expect(logsResp.status).toBe(200);
      const logsBody = (await logsResp.json()) as { items: Array<{ action: string; summary: string }> };
      expect(logsBody.items.some((l) => l.action === 'transaction.create' && l.summary.includes('SSE_LIVE_TX'))).toBe(
        true
      );
    } finally {
      ac.abort();
      reader.releaseLock();
    }
  });
});
