import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestServer, registerUser, type TestContext } from './helpers.js';

describe('Auth, Ledger Isolation, RBAC, and Virtual Member Invite Linking', () => {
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

  it('returns health status and persists auto-generated session secret in DATA_DIR/.secret', async () => {
    const { server, dataDir } = await setup();

    const secretPath = path.join(dataDir, '.secret');
    expect(fs.existsSync(secretPath)).toBe(true);
    expect(fs.readFileSync(secretPath, 'utf8').trim().length).toBeGreaterThanOrEqual(32);

    const healthRes = await server.app.inject({ method: 'GET', url: '/api/health' });
    expect(healthRes.statusCode).toBe(200);
    const body = healthRes.json();
    expect(body.ok).toBe(true);
    expect(body.service).toBe('bookisle');
    expect(body.version).toBe('1.0.0');
    expect(typeof body.timestamp).toBe('string');
  });

  it('supports registration with default Chinese ledger, cookie & bearer auth, login, and logout', async () => {
    const { server } = await setup();

    const alice = await registerUser(server, {
      username: 'alice',
      email: 'alice@example.com',
      displayName: '林晚秋',
      password: 'Password123!',
    });

    expect(alice.user.username).toBe('alice');
    expect(alice.defaultLedger.type).toBe('personal');
    expect(alice.cookieHeader).toContain('bookisle_session=');

    // Bearer token works
    const meBearer = await server.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${alice.token}` },
    });
    expect(meBearer.statusCode).toBe(200);
    expect(meBearer.json().user.id).toBe(alice.user.id);

    // HTTP-only cookie works
    const meCookie = await server.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: alice.cookieHeader },
    });
    expect(meCookie.statusCode).toBe(200);
    expect(meCookie.json().user.displayName).toBe('林晚秋');

    // Verify seeded Chinese accounts & categories on default ledger
    const ledgerDetail = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${alice.defaultLedger.id}`,
      headers: { authorization: `Bearer ${alice.token}` },
    });
    expect(ledgerDetail.statusCode).toBe(200);
    const detail = ledgerDetail.json();
    expect(detail.accounts.map((a: any) => a.name)).toEqual(['现金', '微信', '支付宝', '银行卡']);
    expect(detail.categories.filter((c: any) => c.type === 'expense').length).toBe(10);
    expect(detail.categories.filter((c: any) => c.type === 'income').length).toBe(6);

    // Login via email works
    const loginRes = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'alice@example.com', password: 'Password123!' },
    });
    expect(loginRes.statusCode).toBe(200);
    const newToken = loginRes.json().token;
    expect(typeof newToken).toBe('string');

    // Wrong password rejected
    const badLogin = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: 'WrongPassword!' },
    });
    expect(badLogin.statusCode).toBe(401);

    // Logout invalidates session
    const logoutRes = await server.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { authorization: `Bearer ${newToken}` },
    });
    expect(logoutRes.statusCode).toBe(200);

    const afterLogout = await server.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${newToken}` },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('enforces strict multi-ledger isolation and rejects cross-ledger entity smuggling', async () => {
    const { server } = await setup();

    const alice = await registerUser(server, {
      username: 'alice_iso',
      displayName: 'Alice',
      password: 'Password123!',
    });
    const bob = await registerUser(server, {
      username: 'bob_iso',
      displayName: 'Bob',
      password: 'Password123!',
    });

    // Bob cannot access Alice's ledger
    const bobReadAlice = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${alice.defaultLedger.id}`,
      headers: { authorization: `Bearer ${bob.token}` },
    });
    expect(bobReadAlice.statusCode).toBe(403);

    const bobTxAlice = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${alice.defaultLedger.id}/transactions`,
      headers: { authorization: `Bearer ${bob.token}` },
    });
    expect(bobTxAlice.statusCode).toBe(403);

    // Nonexistent ledger returns 404
    const missingLedger = await server.app.inject({
      method: 'GET',
      url: '/api/ledgers/nonexistent-id/transactions',
      headers: { authorization: `Bearer ${bob.token}` },
    });
    expect(missingLedger.statusCode).toBe(404);

    // Cross-ledger category smuggling: Bob tries to use Alice's categoryId inside Bob's own ledger
    const aliceCats = (
      await server.app.inject({
        method: 'GET',
        url: `/api/ledgers/${alice.defaultLedger.id}/categories`,
        headers: { authorization: `Bearer ${alice.token}` },
      })
    ).json().categories;

    const smuggleRes = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${bob.defaultLedger.id}/transactions`,
      headers: { authorization: `Bearer ${bob.token}` },
      payload: {
        type: 'expense',
        amountCents: 2500,
        categoryId: aliceCats[0].id,
      },
    });
    expect(smuggleRes.statusCode).toBe(400);
    expect(smuggleRes.json().error.code).toBe('INVALID_CATEGORY');
  });

  it('enforces RBAC roles (viewer, editor, admin, owner) and links virtual members via invite code', async () => {
    const { server } = await setup();

    const owner = await registerUser(server, {
      username: 'owner_u',
      displayName: '账本主人',
      password: 'Password123!',
    });
    const viewerUser = await registerUser(server, {
      username: 'viewer_u',
      displayName: '只读访客',
      password: 'Password123!',
    });
    const companionUser = await registerUser(server, {
      username: 'companion_u',
      displayName: '林知夏账号',
      password: 'Password123!',
    });

    // Create travel ledger
    const createLedgerRes = await server.app.inject({
      method: 'POST',
      url: '/api/ledgers',
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { name: '家庭协作账本', type: 'family' },
    });
    expect(createLedgerRes.statusCode).toBe(201);
    const ledgerId = createLedgerRes.json().ledger.id;
    const ownerMemberId = createLedgerRes.json().member.id;

    // Add virtual/offline companion
    const vmRes = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/members`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { displayName: '林知夏', role: 'editor' },
    });
    expect(vmRes.statusCode).toBe(201);
    const virtualMember = vmRes.json().member;
    expect(virtualMember.isVirtual).toBe(true);
    expect(virtualMember.userId).toBeNull();

    // Create an AA split involving the virtual member BEFORE she joins
    const splitTxRes = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: {
        type: 'expense',
        amountCents: 10000,
        note: '晚饭 AA',
        isSplit: true,
        splitMode: 'equal',
        payers: [{ memberId: ownerMemberId, amountCents: 10000 }],
        participants: [{ memberId: ownerMemberId }, { memberId: virtualMember.id }],
      },
    });
    expect(splitTxRes.statusCode).toBe(201);

    // Deleting a member who already participated in splits must be blocked (409)
    const delInUseRes = await server.app.inject({
      method: 'DELETE',
      url: `/api/ledgers/${ledgerId}/members/${virtualMember.id}`,
      headers: { authorization: `Bearer ${owner.token}` },
    });
    expect(delInUseRes.statusCode).toBe(409);

    // Create invite bound to virtualMember (role: editor)
    const inviteVmRes = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/invites`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { role: 'editor', targetVirtualMemberId: virtualMember.id },
    });
    expect(inviteVmRes.statusCode).toBe(201);
    const vmCode = inviteVmRes.json().invite.code;

    // Companion joins via invite code -> seamlessly links to virtualMember.id!
    const joinVmRes = await server.app.inject({
      method: 'POST',
      url: `/api/invites/${vmCode}/join`,
      headers: { authorization: `Bearer ${companionUser.token}` },
    });
    expect(joinVmRes.statusCode).toBe(200);
    expect(joinVmRes.json().linkedVirtualMember).toBe(true);
    expect(joinVmRes.json().member.id).toBe(virtualMember.id);
    expect(joinVmRes.json().member.isVirtual).toBe(false);
    expect(joinVmRes.json().member.userId).toBe(companionUser.user.id);

    // Verify companion immediately sees her exact -¥50.00 AA balance inherited from virtual member!
    const traceRes = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/aa/trace/${virtualMember.id}`,
      headers: { authorization: `Bearer ${companionUser.token}` },
    });
    expect(traceRes.statusCode).toBe(200);
    expect(traceRes.json().finalBalanceCents).toBe(-5000);

    // Editor cannot create invites or patch ledger settings (403)
    const editorCreateInvite = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/invites`,
      headers: { authorization: `Bearer ${companionUser.token}` },
      payload: { role: 'viewer' },
    });
    expect(editorCreateInvite.statusCode).toBe(403);

    const editorPatchLedger = await server.app.inject({
      method: 'PATCH',
      url: `/api/ledgers/${ledgerId}`,
      headers: { authorization: `Bearer ${companionUser.token}` },
      payload: { name: '篡改账本名' },
    });
    expect(editorPatchLedger.statusCode).toBe(403);

    // Create viewer invite & join viewerUser
    const viewerInvite = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/invites`,
        headers: { authorization: `Bearer ${owner.token}` },
        payload: { role: 'viewer', maxUses: 2 },
      })
    ).json().invite;

    const joinViewerRes = await server.app.inject({
      method: 'POST',
      url: `/api/invites/${viewerInvite.code}/join`,
      headers: { authorization: `Bearer ${viewerUser.token}` },
    });
    expect(joinViewerRes.statusCode).toBe(200);
    expect(joinViewerRes.json().member.role).toBe('viewer');

    // Viewer can read transactions & AA summary
    const viewerRead = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/aa/summary`,
      headers: { authorization: `Bearer ${viewerUser.token}` },
    });
    expect(viewerRead.statusCode).toBe(200);

    // Viewer CANNOT create transactions or settlements
    const viewerWriteTx = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: { authorization: `Bearer ${viewerUser.token}` },
      payload: { type: 'expense', amountCents: 1000 },
    });
    expect(viewerWriteTx.statusCode).toBe(403);

    const viewerWriteSettle = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/settlements`,
      headers: { authorization: `Bearer ${viewerUser.token}` },
      payload: { fromMemberId: virtualMember.id, toMemberId: ownerMemberId, amountCents: 5000 },
    });
    expect(viewerWriteSettle.statusCode).toBe(403);

    // Promote companion to admin; admin can edit ledger settings, CANNOT delete ledger
    const promoteRes = await server.app.inject({
      method: 'PATCH',
      url: `/api/ledgers/${ledgerId}/members/${virtualMember.id}`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { role: 'admin' },
    });
    expect(promoteRes.statusCode).toBe(200);
    expect(promoteRes.json().member.role).toBe('admin');

    const adminPatchLedger = await server.app.inject({
      method: 'PATCH',
      url: `/api/ledgers/${ledgerId}`,
      headers: { authorization: `Bearer ${companionUser.token}` },
      payload: { description: '管理员更新描述' },
    });
    expect(adminPatchLedger.statusCode).toBe(200);

    const adminDeleteLedger = await server.app.inject({
      method: 'DELETE',
      url: `/api/ledgers/${ledgerId}`,
      headers: { authorization: `Bearer ${companionUser.token}` },
    });
    expect(adminDeleteLedger.statusCode).toBe(403);

    // Last owner cannot demote self
    const demoteLastOwner = await server.app.inject({
      method: 'PATCH',
      url: `/api/ledgers/${ledgerId}/members/${ownerMemberId}`,
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { role: 'admin' },
    });
    expect(demoteLastOwner.statusCode).toBe(409);

    // Owner CAN delete ledger cleanly
    const ownerDelete = await server.app.inject({
      method: 'DELETE',
      url: `/api/ledgers/${ledgerId}`,
      headers: { authorization: `Bearer ${owner.token}` },
    });
    expect(ownerDelete.statusCode).toBe(200);
  });
});
