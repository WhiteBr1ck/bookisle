import { afterEach, describe, expect, it } from 'vitest';
import { createTestServer, registerUser, type TestContext } from './helpers.js';

describe('User Profile, Password Management, and Calendar Year Aggregation', () => {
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

  it('updates username and displayName independently, rejects duplicate username with 409, syncs ledger_members, and supports login with new username', async () => {
    const { server } = await setup();

    const alice = await registerUser(server, {
      username: 'alice_orig',
      displayName: '林晚秋',
      password: 'Password123!',
    });
    await registerUser(server, {
      username: 'taken_user',
      displayName: '已占用',
      password: 'Password123!',
    });

    const auth = { authorization: `Bearer ${alice.token}` };

    // Create a second ledger so we can verify displayName sync across ALL ledgers
    const secondLedger = (
      await server.app.inject({
        method: 'POST',
        url: '/api/ledgers',
        headers: auth,
        payload: { name: '旅行账本', type: 'travel' },
      })
    ).json().ledger;

    // Duplicate username rejected with 409 USERNAME_TAKEN
    const dupRes = await server.app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: auth,
      payload: { username: 'TAKEN_USER' },
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json()).toEqual({
      error: {
        code: 'USERNAME_TAKEN',
        message: '该用户 ID 已被占用',
      },
    });

    // Whitespace or too-short username rejected with 400
    const badSpace = await server.app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: auth,
      payload: { username: 'bad user' },
    });
    expect(badSpace.statusCode).toBe(400);

    const tooShort = await server.app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: auth,
      payload: { username: 'ab' },
    });
    expect(tooShort.statusCode).toBe(400);

    // 1. Update displayName ONLY -> username remains unchanged, ledger_members synced everywhere
    const nameOnlyRes = await server.app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: auth,
      payload: { displayName: '晚秋新昵称' },
    });
    expect(nameOnlyRes.statusCode).toBe(200);
    expect(nameOnlyRes.json().user.username).toBe('alice_orig');
    expect(nameOnlyRes.json().user.displayName).toBe('晚秋新昵称');
    expect(nameOnlyRes.json().user.isAdmin).toBe(false);

    const m1 = (
      await server.app.inject({
        method: 'GET',
        url: `/api/ledgers/${alice.defaultLedger.id}/members`,
        headers: auth,
      })
    ).json().members;
    const m2 = (
      await server.app.inject({
        method: 'GET',
        url: `/api/ledgers/${secondLedger.id}/members`,
        headers: auth,
      })
    ).json().members;
    expect(m1[0].displayName).toBe('晚秋新昵称');
    expect(m2[0].displayName).toBe('晚秋新昵称');

    // 2. Update username ONLY -> displayName remains unchanged, normalized to lowercase
    const idOnlyRes = await server.app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: auth,
      payload: { username: '  Alice_New.2026 ' },
    });
    expect(idOnlyRes.statusCode).toBe(200);
    expect(idOnlyRes.json().user.username).toBe('alice_new.2026');
    expect(idOnlyRes.json().user.displayName).toBe('晚秋新昵称');

    // Old username can no longer log in; new username succeeds
    const oldLogin = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice_orig', password: 'Password123!' },
    });
    expect(oldLogin.statusCode).toBe(401);

    const newLogin = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice_new.2026', password: 'Password123!' },
    });
    expect(newLogin.statusCode).toBe(200);
    expect(newLogin.json().user.id).toBe(alice.user.id);
    expect(newLogin.json().user.displayName).toBe('晚秋新昵称');
  });

  it('validates current password and updates password cleanly via POST /api/auth/password', async () => {
    const { server } = await setup();
    const user = await registerUser(server, {
      username: 'pwd_user',
      displayName: '密码测试',
      password: 'OldPassword123!',
    });
    const auth = { authorization: `Bearer ${user.token}` };

    // Wrong current password -> 400 INVALID_CURRENT_PASSWORD
    const wrongCur = await server.app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: auth,
      payload: { currentPassword: 'WrongPassword!', newPassword: 'NewPassword456!' },
    });
    expect(wrongCur.statusCode).toBe(400);
    expect(wrongCur.json()).toEqual({
      error: {
        code: 'INVALID_CURRENT_PASSWORD',
        message: '当前密码不正确',
      },
    });

    // Too short new password -> 400
    const shortPwd = await server.app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: auth,
      payload: { currentPassword: 'OldPassword123!', newPassword: '123' },
    });
    expect(shortPwd.statusCode).toBe(400);

    // Valid password change -> 200 { ok: true }
    const okRes = await server.app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: auth,
      payload: { currentPassword: 'OldPassword123!', newPassword: 'NewPassword456!' },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toEqual({ ok: true });

    // Old password fails login, new password succeeds
    const oldLogin = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'pwd_user', password: 'OldPassword123!' },
    });
    expect(oldLogin.statusCode).toBe(401);

    const newLogin = await server.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'pwd_user', password: 'NewPassword456!' },
    });
    expect(newLogin.statusCode).toBe(200);
  });

  it('aggregates 12 monthly integer-cent totals on GET /api/ledgers/:id/calendar?year=YYYY and enforces isolation', async () => {
    const { server } = await setup();
    const owner = await registerUser(server, {
      username: 'cal_year_owner',
      displayName: '年度账本主',
      password: 'Password123!',
    });
    const outsider = await registerUser(server, {
      username: 'cal_year_outsider',
      displayName: '外人',
      password: 'Password123!',
    });
    const ledgerId = owner.defaultLedger.id;
    const auth = { authorization: `Bearer ${owner.token}` };

    const detail = (
      await server.app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}`, headers: auth })
    ).json();
    const bankId = detail.accounts.find((a: any) => a.name === '银行卡').id;
    const wechatId = detail.accounts.find((a: any) => a.name === '微信').id;

    // Seed transactions across Jan, Jun, Dec 2026 (plus 2025 outlier that must be excluded)
    const fixtures = [
      { type: 'income', amountCents: 1_000_000, occurredAt: '2026-01-05T10:00:00.000Z', accountId: bankId, note: '一月工资' },
      { type: 'expense', amountCents: 234_567, occurredAt: '2026-01-18T12:00:00.000Z', accountId: wechatId, note: '一月支出' },
      { type: 'transfer', amountCents: 500_000, occurredAt: '2026-01-20T12:00:00.000Z', fromAccountId: bankId, toAccountId: wechatId, note: '转账不计入收支' },
      { type: 'reimbursement', amountCents: 45_000, occurredAt: '2026-06-10T08:00:00.000Z', accountId: bankId, note: '六月差旅报销' },
      { type: 'refund', amountCents: 12_345, occurredAt: '2026-06-15T14:00:00.000Z', accountId: wechatId, note: '六月退款' },
      { type: 'expense', amountCents: 88_888, occurredAt: '2026-12-31T23:50:00.000Z', accountId: wechatId, note: '跨年晚餐' },
      { type: 'expense', amountCents: 99_999, occurredAt: '2025-12-31T23:50:00.000Z', accountId: wechatId, note: '去年支出不计入2026' },
    ];

    for (const payload of fixtures) {
      const r = await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/transactions`,
        headers: auth,
        payload,
      });
      expect(r.statusCode).toBe(201);
    }

    const res = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/calendar?year=2026`,
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.year).toBe('2026');
    expect(body.months).toHaveLength(12);
    expect(body.totalIncomeCents).toBe(1_000_000 + 12_345);
    expect(body.totalExpenseCents).toBe(234_567 + 45_000 + 88_888);
    expect(body.totalNetCents).toBe(1_012_345 - 368_455);
    expect(body.totalCount).toBe(6);

    const jan = body.months[0];
    expect(jan).toEqual({
      month: '2026-01',
      monthIndex: 1,
      incomeCents: 1_000_000,
      expenseCents: 234_567,
      netCents: 1_000_000 - 234_567,
      count: 3, // income + expense + transfer
    });

    const feb = body.months[1];
    expect(feb).toEqual({
      month: '2026-02',
      monthIndex: 2,
      incomeCents: 0,
      expenseCents: 0,
      netCents: 0,
      count: 0,
    });

    const jun = body.months[5];
    expect(jun).toEqual({
      month: '2026-06',
      monthIndex: 6,
      incomeCents: 12_345,
      expenseCents: 45_000,
      netCents: 12_345 - 45_000,
      count: 2,
    });

    const dec = body.months[11];
    expect(dec).toEqual({
      month: '2026-12',
      monthIndex: 12,
      incomeCents: 0,
      expenseCents: 88_888,
      netCents: -88_888,
      count: 1,
    });

    // Invalid year format -> 400
    const badYear = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/calendar?year=2026-01`,
      headers: auth,
    });
    expect(badYear.statusCode).toBe(400);

    // Ledger isolation: outsider gets 403, missing ledger gets 404, unauthenticated gets 401
    expect(
      (
        await server.app.inject({
          method: 'GET',
          url: `/api/ledgers/${ledgerId}/calendar?year=2026`,
          headers: { authorization: `Bearer ${outsider.token}` },
        })
      ).statusCode
    ).toBe(403);

    expect(
      (
        await server.app.inject({
          method: 'GET',
          url: '/api/ledgers/missing-id/calendar?year=2026',
          headers: auth,
        })
      ).statusCode
    ).toBe(404);

    expect(
      (
        await server.app.inject({
          method: 'GET',
          url: `/api/ledgers/${ledgerId}/calendar?year=2026`,
        })
      ).statusCode
    ).toBe(401);
  });
});
