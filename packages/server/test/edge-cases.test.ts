import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type BookIsleServer } from '../src/app.js';
import { createTestServer, registerUser, type TestContext } from './helpers.js';

describe('Edge Cases: SPA Fallback, Invite Limits, Batch Isolation & Debt Simplification Reduction', () => {
  const contexts: TestContext[] = [];
  const tempDirs: string[] = [];
  const servers: BookIsleServer[] = [];

  async function setup(): Promise<TestContext> {
    const ctx = await createTestServer();
    contexts.push(ctx);
    return ctx;
  }

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop()!.close();
    }
    while (contexts.length > 0) {
      await contexts.pop()!.cleanup();
    }
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('serves built WEB_DIST_DIR static files with SPA fallback while returning 404 JSON for unknown /api routes', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookisle-spa-data-'));
    const webDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookisle-spa-web-'));
    tempDirs.push(dataDir, webDistDir);

    fs.writeFileSync(path.join(webDistDir, 'index.html'), '<!doctype html><html><body>BookIsle SPA</body></html>');
    fs.writeFileSync(path.join(webDistDir, 'manifest.webmanifest'), '{"name":"BookIsle"}');

    const server = await createApp({
      dataDir,
      webDistDir,
      enableRecurringScheduler: false,
      logger: false,
    });
    servers.push(server);

    const rootRes = await server.app.inject({ method: 'GET', url: '/' });
    expect(rootRes.statusCode).toBe(200);
    expect(rootRes.body).toContain('BookIsle SPA');

    const spaRouteRes = await server.app.inject({ method: 'GET', url: '/ledgers/abc/aa' });
    expect(spaRouteRes.statusCode).toBe(200);
    expect(spaRouteRes.body).toContain('BookIsle SPA');

    const assetRes = await server.app.inject({ method: 'GET', url: '/manifest.webmanifest' });
    expect(assetRes.statusCode).toBe(200);
    expect(assetRes.body).toContain('"BookIsle"');

    const api404 = await server.app.inject({ method: 'GET', url: '/api/nonexistent' });
    expect(api404.statusCode).toBe(404);
    expect(api404.json().error.code).toBe('NOT_FOUND');
  });

  it('enforces invite maxUses, expiration, revocation, and rejects cross-ledger batch edit', async () => {
    const { server } = await setup();
    const owner = await registerUser(server, {
      username: 'inv_owner',
      displayName: 'Owner',
      password: 'Password123!',
    });
    const u1 = await registerUser(server, {
      username: 'inv_u1',
      displayName: 'U1',
      password: 'Password123!',
    });
    const u2 = await registerUser(server, {
      username: 'inv_u2',
      displayName: 'U2',
      password: 'Password123!',
    });

    const authOwner = { authorization: `Bearer ${owner.token}` };

    // Create a second ledger owned by the same user to test cross-ledger batch edit rejection
    const ledger2 = (
      await server.app.inject({
        method: 'POST',
        url: '/api/ledgers',
        headers: authOwner,
        payload: { name: '第二个账本', type: 'custom' },
      })
    ).json().ledger;

    const txInLedger1 = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${owner.defaultLedger.id}/transactions`,
        headers: authOwner,
        payload: { type: 'expense', amountCents: 1200, note: 'L1 tx' },
      })
    ).json().transaction;

    const txInLedger2 = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledger2.id}/transactions`,
        headers: authOwner,
        payload: { type: 'expense', amountCents: 2400, note: 'L2 tx' },
      })
    ).json().transaction;

    // Cross-ledger batch edit MUST fail atomically without modifying either tx
    const crossBatch = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${owner.defaultLedger.id}/transactions/batch-edit`,
      headers: authOwner,
      payload: {
        transactionIds: [txInLedger1.id, txInLedger2.id],
        delete: true,
      },
    });
    expect(crossBatch.statusCode).toBe(400);
    expect(crossBatch.json().error.code).toBe('BATCH_TX_NOT_FOUND');

    // Confirm txInLedger1 still exists
    const stillThere = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${owner.defaultLedger.id}/transactions/${txInLedger1.id}`,
      headers: authOwner,
    });
    expect(stillThere.statusCode).toBe(200);

    // Invite with maxUses: 1
    const singleUseInvite = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledger2.id}/invites`,
        headers: authOwner,
        payload: { role: 'viewer', maxUses: 1 },
      })
    ).json().invite;

    const j1 = await server.app.inject({
      method: 'POST',
      url: `/api/invites/${singleUseInvite.code}/join`,
      headers: { authorization: `Bearer ${u1.token}` },
    });
    expect(j1.statusCode).toBe(200);

    const j2 = await server.app.inject({
      method: 'POST',
      url: `/api/invites/${singleUseInvite.code}/join`,
      headers: { authorization: `Bearer ${u2.token}` },
    });
    expect(j2.statusCode).toBe(400);
    expect(j2.json().error.code).toBe('INVITE_EXHAUSTED');

    // Revoked invite cannot be joined
    const revokable = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledger2.id}/invites`,
        headers: authOwner,
        payload: { role: 'editor' },
      })
    ).json().invite;

    await server.app.inject({
      method: 'DELETE',
      url: `/api/ledgers/${ledger2.id}/invites/${revokable.id}`,
      headers: authOwner,
    });

    const joinRevoked = await server.app.inject({
      method: 'POST',
      url: `/api/invites/${revokable.code}/join`,
      headers: { authorization: `Bearer ${u2.token}` },
    });
    expect(joinRevoked.statusCode).toBe(404);

    // Expired invite cannot be joined
    const expired = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledger2.id}/invites`,
        headers: authOwner,
        payload: { role: 'editor', expiresAt: '2020-01-01T00:00:00.000Z' },
      })
    ).json().invite;

    const joinExpired = await server.app.inject({
      method: 'POST',
      url: `/api/invites/${expired.code}/join`,
      headers: { authorization: `Bearer ${u2.token}` },
    });
    expect(joinExpired.statusCode).toBe(400);
    expect(joinExpired.json().error.code).toBe('INVITE_EXPIRED');
  });

  it('reduces cyclic/transitive AA debts via simplifyDebts compared to raw pairwiseDebts', async () => {
    const { server } = await setup();
    const owner = await registerUser(server, {
      username: 'cycle_owner',
      displayName: 'A',
      password: 'Password123!',
    });
    const auth = { authorization: `Bearer ${owner.token}` };
    const ledgerRes = (
      await server.app.inject({
        method: 'POST',
        url: '/api/ledgers',
        headers: auth,
        payload: { name: '债务简化验证', type: 'team' },
      })
    ).json();
    const ledgerId = ledgerRes.ledger.id;
    const mA = ledgerRes.member.id;
    const mB = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/members`,
        headers: auth,
        payload: { displayName: 'B' },
      })
    ).json().member.id;
    const mC = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/members`,
        headers: auth,
        payload: { displayName: 'C' },
      })
    ).json().member.id;

    // A pays ¥100 for B (B owes A ¥100)
    await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'expense',
        amountCents: 10_000,
        note: 'A代付B',
        isSplit: true,
        splitMode: 'exact',
        payers: [{ memberId: mA, amountCents: 10_000 }],
        participants: [{ memberId: mB, exactCents: 10_000 }],
      },
    });
    // B pays ¥100 for C (C owes B ¥100)
    await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'expense',
        amountCents: 10_000,
        note: 'B代付C',
        isSplit: true,
        splitMode: 'exact',
        payers: [{ memberId: mB, amountCents: 10_000 }],
        participants: [{ memberId: mC, exactCents: 10_000 }],
      },
    });

    const summary = (
      await server.app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}/aa/summary`, headers: auth })
    ).json();
    expect(summary.balanced).toBe(true);
    expect(summary.totalBalanceCheck).toBe(0);
    // Pairwise has 2 transfers (B->A ¥100, C->B ¥100), simplified collapses cleanly to 1 transfer (C->A ¥100)!
    expect(summary.pairwiseDebts).toHaveLength(2);
    expect(summary.simplifiedDebts).toEqual([
      { fromMemberId: mC, toMemberId: mA, amountCents: 10_000 },
    ]);
  });

  it('blocks cross-ledger smuggling in recurring rules & templates and survives deleted tags during run-due', async () => {
    const { server } = await setup();
    const alice = await registerUser(server, {
      username: 'iso_rec_alice',
      displayName: 'Alice',
      password: 'Password123!',
    });
    const bob = await registerUser(server, {
      username: 'iso_rec_bob',
      displayName: 'Bob',
      password: 'Password123!',
    });
    const authA = { authorization: `Bearer ${alice.token}` };
    const authB = { authorization: `Bearer ${bob.token}` };
    const ledgerA = alice.defaultLedger.id;
    const ledgerB = bob.defaultLedger.id;

    // Gather Alice's ledger entities to attempt smuggling into Bob's ledger
    const detailA = (await server.app.inject({ method: 'GET', url: `/api/ledgers/${ledgerA}`, headers: authA })).json();
    const catA = detailA.categories[0].id;
    const accA = detailA.accounts[0].id;
    const tagA = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerA}/tags`,
        headers: authA,
        payload: { name: 'AliceTag' },
      })
    ).json().tag.id;

    const detailB = (await server.app.inject({ method: 'GET', url: `/api/ledgers/${ledgerB}`, headers: authB })).json();
    const accB1 = detailB.accounts[0].id;
    const tagBKeep = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerB}/tags`,
        headers: authB,
        payload: { name: '保留标签' },
      })
    ).json().tag.id;
    const tagBDelete = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerB}/tags`,
        headers: authB,
        payload: { name: '待删标签' },
      })
    ).json().tag.id;

    // 1. POST /recurring rejects cross-ledger tagIds
    const badPostRecTag = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerB}/recurring`,
      headers: authB,
      payload: {
        name: '非法标签周期',
        type: 'expense',
        amountCents: 1000,
        frequency: 'monthly',
        nextRunDate: '2026-04-01',
        tagIds: [tagA],
      },
    });
    expect(badPostRecTag.statusCode).toBe(400);
    expect(badPostRecTag.json().error.code).toBe('INVALID_TAG');

    // Create a valid recurring rule in Bob's ledger with two tags
    const validRec = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerB}/recurring`,
        headers: authB,
        payload: {
          name: '宽带月租',
          type: 'expense',
          amountCents: 9900,
          accountId: accB1,
          frequency: 'monthly',
          nextRunDate: '2026-04-01',
          tagIds: [tagBKeep, tagBDelete],
        },
      })
    ).json().rule;

    // 2. PATCH /recurring rejects cross-ledger categoryId, accountId, toAccountId, tagIds, and invalid transfer
    expect(
      (
        await server.app.inject({
          method: 'PATCH',
          url: `/api/ledgers/${ledgerB}/recurring/${validRec.id}`,
          headers: authB,
          payload: { categoryId: catA },
        })
      ).statusCode
    ).toBe(400);

    expect(
      (
        await server.app.inject({
          method: 'PATCH',
          url: `/api/ledgers/${ledgerB}/recurring/${validRec.id}`,
          headers: authB,
          payload: { accountId: accA },
        })
      ).statusCode
    ).toBe(400);

    expect(
      (
        await server.app.inject({
          method: 'PATCH',
          url: `/api/ledgers/${ledgerB}/recurring/${validRec.id}`,
          headers: authB,
          payload: { toAccountId: accA },
        })
      ).statusCode
    ).toBe(400);

    expect(
      (
        await server.app.inject({
          method: 'PATCH',
          url: `/api/ledgers/${ledgerB}/recurring/${validRec.id}`,
          headers: authB,
          payload: { tagIds: [tagA] },
        })
      ).statusCode
    ).toBe(400);

    expect(
      (
        await server.app.inject({
          method: 'PATCH',
          url: `/api/ledgers/${ledgerB}/recurring/${validRec.id}`,
          headers: authB,
          payload: { type: 'transfer', accountId: accB1, toAccountId: accB1 },
        })
      ).statusCode
    ).toBe(400);

    // 3. POST & PATCH /templates reject cross-ledger categoryId, accountId, toAccountId, and tagIds
    expect(
      (
        await server.app.inject({
          method: 'POST',
          url: `/api/ledgers/${ledgerB}/templates`,
          headers: authB,
          payload: { name: '非法转入模板', type: 'transfer', accountId: accB1, toAccountId: accA },
        })
      ).statusCode
    ).toBe(400);

    expect(
      (
        await server.app.inject({
          method: 'POST',
          url: `/api/ledgers/${ledgerB}/templates`,
          headers: authB,
          payload: { name: '非法标签模板', type: 'expense', tagIds: [tagA] },
        })
      ).statusCode
    ).toBe(400);

    const validTpl = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerB}/templates`,
        headers: authB,
        payload: { name: '正常模板', type: 'expense', amountCents: 2000, accountId: accB1 },
      })
    ).json().template;

    for (const badPatch of [
      { categoryId: catA },
      { accountId: accA },
      { toAccountId: accA },
      { tagIds: [tagA] },
    ]) {
      const res = await server.app.inject({
        method: 'PATCH',
        url: `/api/ledgers/${ledgerB}/templates/${validTpl.id}`,
        headers: authB,
        payload: badPatch,
      });
      expect(res.statusCode).toBe(400);
    }

    // 4. Delete tagBDelete, then run-due -> succeeds cleanly and attaches only remaining tagBKeep!
    const delTagRes = await server.app.inject({
      method: 'DELETE',
      url: `/api/ledgers/${ledgerB}/tags/${tagBDelete}`,
      headers: authB,
    });
    expect(delTagRes.statusCode).toBe(200);

    const runDueRes = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerB}/recurring/run-due`,
      headers: authB,
      payload: { upToDate: '2026-04-05' },
    });
    expect(runDueRes.statusCode).toBe(200);
    expect(runDueRes.json().generatedCount).toBe(1);
    expect(runDueRes.json().transactions[0].tagIds).toEqual([tagBKeep]);
  });
});
