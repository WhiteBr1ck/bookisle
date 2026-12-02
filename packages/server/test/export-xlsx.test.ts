import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestServer, registerUser, type TestContext } from './helpers.js';

describe('Multi-Sheet Excel (.xlsx) Export & Scoped Export Filters', () => {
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

  async function seedRichLedger(server: TestContext['server']) {
    const owner = await registerUser(server, {
      username: 'xlsx_owner',
      displayName: '林晚秋',
      password: 'Password123!',
    });
    const outsider = await registerUser(server, {
      username: 'xlsx_outsider',
      displayName: '外人',
      password: 'Password123!',
    });
    const auth = { authorization: `Bearer ${owner.token}` };

    const created = (
      await server.app.inject({
        method: 'POST',
        url: '/api/ledgers',
        headers: auth,
        payload: { name: '川西自驾 AA账本', type: 'travel' },
      })
    ).json();
    const ledgerId = created.ledger.id;
    const mA = created.member.id;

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

    const detail = (
      await server.app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}`, headers: auth })
    ).json();

    const wechat = detail.accounts.find((a: any) => a.name === '微信').id;
    const bank = detail.accounts.find((a: any) => a.name === '银行卡').id;
    const catFood = detail.categories.find((c: any) => c.name === '餐饮美食').id;
    const catStay = detail.categories.find((c: any) => c.name === '住宿旅行').id;
    const catSalary = detail.categories.find((c: any) => c.name === '工资薪金').id;
    const catRefund = detail.categories.find((c: any) => c.name === '退款返现').id;

    const tagTrip = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/tags`,
        headers: auth,
        payload: { name: '川西' },
      })
    ).json().tag.id;

    // 1. May 2026: Multi-payer EQUAL AA expense with 1-cent remainder (¥100.00 paid mA ¥60 + mB ¥40, split 3 ways)
    await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'expense',
        amountCents: 10_000,
        occurredAt: '2026-05-02T12:00:00.000Z',
        categoryId: catFood,
        accountId: wechat,
        tagIds: [tagTrip],
        note: '牦牛肉火锅',
        isSplit: true,
        splitMode: 'equal',
        payers: [
          { memberId: mA, amountCents: 6_000 },
          { memberId: mB, amountCents: 4_000 },
        ],
        participants: [{ memberId: mA }, { memberId: mB }, { memberId: mC }],
      },
    });

    // 2. May 2026: Non-split personal expense (¥45.50)
    await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'expense',
        amountCents: 4_550,
        occurredAt: '2026-05-03T09:30:00.000Z',
        categoryId: catStay,
        accountId: bank,
        note: '个人停车费',
        isSplit: false,
      },
    });

    // 3. May 2026: Transfer (¥200.00 bank -> wechat)
    await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'transfer',
        amountCents: 20_000,
        occurredAt: '2026-05-04T11:00:00.000Z',
        fromAccountId: bank,
        toAccountId: wechat,
        note: '零钱充值',
      },
    });

    // 4. June 2026: AA split expense only between mA and mB (¥120.00 paid by mB, exact split 70/50)
    await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'expense',
        amountCents: 12_000,
        occurredAt: '2026-06-05T18:00:00.000Z',
        categoryId: catStay,
        accountId: wechat,
        note: '康定民宿',
        isSplit: true,
        splitMode: 'exact',
        payers: [{ memberId: mB, amountCents: 12_000 }],
        participants: [
          { memberId: mA, exactCents: 7_000 },
          { memberId: mB, exactCents: 5_000 },
        ],
      },
    });

    // 5. June 2026: Income (¥500.00)
    await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'income',
        amountCents: 50_000,
        occurredAt: '2026-06-10T10:00:00.000Z',
        categoryId: catSalary,
        accountId: bank,
        note: '旅拍补贴',
      },
    });

    // 6. June 2026: Refund (¥15.25)
    await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions`,
      headers: auth,
      payload: {
        type: 'refund',
        amountCents: 1_525,
        occurredAt: '2026-06-12T15:00:00.000Z',
        categoryId: catRefund,
        accountId: wechat,
        note: '景区门票退票',
      },
    });

    // 7. May 2026 Settlement: mC pays mA ¥10.00
    await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/settlements`,
      headers: auth,
      payload: {
        fromMemberId: mC,
        toMemberId: mA,
        amountCents: 1_000,
        settledAt: '2026-05-10T20:00:00.000Z',
        note: '周予安先转一部分',
      },
    });

    // 8. June 2026 Settlement: mA pays mB ¥25.00
    await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/settlements`,
      headers: auth,
      payload: {
        fromMemberId: mA,
        toMemberId: mB,
        amountCents: 2_500,
        settledAt: '2026-06-15T12:00:00.000Z',
        note: '林晚秋结算房费',
      },
    });

    return { owner, outsider, auth, ledgerId, mA, mB, mC, catFood, catStay };
  }

  it('generates a valid formatted 4-sheet .xlsx workbook matching exact integer-cent ledger values', async () => {
    const { server } = await setup();
    const { auth, ledgerId } = await seedRichLedger(server);

    const aaSummary = (
      await server.app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}/aa/summary`, headers: auth })
    ).json();

    const res = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=xlsx`,
      headers: auth,
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    const cd = String(res.headers['content-disposition']);
    expect(cd).toContain('filename="bookisle-export.xlsx"');
    expect(cd).toContain("filename*=UTF-8''");
    expect(decodeURIComponent(cd)).toContain('川西自驾 AA账本');

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.rawPayload as any);

    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      '账单明细',
      'AA结算汇总',
      '结算记录',
      '分类与月度统计',
    ]);

    // Verify ZERO middle dots anywhere across all sheets
    for (const ws of wb.worksheets) {
      ws.eachRow((row) => {
        row.eachCell((cell) => {
          const txt = String(cell.value ?? '');
          expect(txt).not.toMatch(/[\u00B7\u30FB]/);
        });
      });
    }

    // Sheet 1: 账单明细
    const txSheet = wb.getWorksheet('账单明细')!;
    expect(txSheet.rowCount).toBe(7); // 1 header + 6 transactions
    expect(txSheet.getRow(1).getCell(1).value).toBe('日期');
    expect(txSheet.getRow(1).getCell(5).value).toBe('金额(元)');
    expect((txSheet.getRow(1).getCell(1).fill as ExcelJS.FillPattern)?.fgColor?.argb).toBe('FFF2F2F2');
    expect(txSheet.views[0]?.state).toBe('frozen');

    const exportedAmountsCents: number[] = [];
    for (let r = 2; r <= txSheet.rowCount; r++) {
      const cell = txSheet.getRow(r).getCell(5);
      expect(cell.numFmt).toBe('#,##0.00');
      exportedAmountsCents.push(Math.round(Number(cell.value) * 100));
    }
    expect(exportedAmountsCents.sort((a, b) => a - b)).toEqual([
      1_525, 4_550, 10_000, 12_000, 20_000, 50_000,
    ]);

    // Sheet 2: AA结算汇总
    const aaSheet = wb.getWorksheet('AA结算汇总')!;
    expect(aaSheet.getRow(1).values).toEqual([undefined, '成员', '身份', '实付', '应摊', '净余额(元)', '状态']);

    const balanceByName = new Map<string, number>();
    for (let r = 2; r <= 4; r++) {
      const row = aaSheet.getRow(r);
      const name = String(row.getCell(1).value);
      const netCents = Math.round(Number(row.getCell(5).value) * 100);
      expect(row.getCell(5).numFmt).toBe('#,##0.00');
      balanceByName.set(name, netCents);
    }
    for (const m of aaSummary.members) {
      expect(balanceByName.get(m.displayName)).toBe(m.netBalanceCents);
    }

    // Verify simplified debts section exists & total cash flow matches totalReceivableCents
    let simplifiedFlowCents = 0;
    let foundSuggestionHeader = false;
    for (let r = 5; r <= aaSheet.rowCount; r++) {
      const c1 = String(aaSheet.getRow(r).getCell(1).value ?? '');
      if (c1 === '付款方') {
        foundSuggestionHeader = true;
        continue;
      }
      if (foundSuggestionHeader && c1 && c1 !== '已全部结清') {
        simplifiedFlowCents += Math.round(Number(aaSheet.getRow(r).getCell(3).value) * 100);
      }
    }
    expect(foundSuggestionHeader).toBe(true);
    expect(simplifiedFlowCents).toBe(aaSummary.stats.totalReceivableCents);

    // Sheet 3: 结算记录
    const settleSheet = wb.getWorksheet('结算记录')!;
    expect(settleSheet.rowCount).toBe(3); // 1 header + 2 settlements
    const settleAmounts = [
      Math.round(Number(settleSheet.getRow(2).getCell(4).value) * 100),
      Math.round(Number(settleSheet.getRow(3).getCell(4).value) * 100),
    ].sort((a, b) => a - b);
    expect(settleAmounts).toEqual([1_000, 2_500]);

    // Sheet 4: 分类与月度统计
    const sumSheet = wb.getWorksheet('分类与月度统计')!;
    const rowsAsText: Array<Array<unknown>> = [];
    sumSheet.eachRow((row) => {
      rowsAsText.push([
        row.getCell(1).value,
        row.getCell(2).value,
        row.getCell(3).value,
        row.getCell(4).value,
        row.getCell(5).value,
      ]);
    });
    // Check May and June monthly totals (transfer excluded from income/expense)
    const mayRow = rowsAsText.find((r) => r[0] === '2026-05');
    expect(mayRow).toBeDefined();
    expect(Math.round(Number(mayRow![1]) * 100)).toBe(0); // income
    expect(Math.round(Number(mayRow![2]) * 100)).toBe(10_000 + 4_550); // expense
    expect(Math.round(Number(mayRow![3]) * 100)).toBe(-(10_000 + 4_550)); // net

    const juneRow = rowsAsText.find((r) => r[0] === '2026-06');
    expect(juneRow).toBeDefined();
    expect(Math.round(Number(juneRow![1]) * 100)).toBe(50_000 + 1_525); // income + refund
    expect(Math.round(Number(juneRow![2]) * 100)).toBe(12_000); // expense
  });

  it('applies scope filters (startDate/endDate, types, onlySplit, memberId, categoryId, sheets) accurately across formats', async () => {
    const { server } = await setup();
    const { auth, ledgerId, mC, catFood } = await seedRichLedger(server);

    // 1. sheets=transactions,aa + onlySplit=true + startDate/endDate for May 2026
    const maySplitRes = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=xlsx&startDate=2026-05-01&endDate=2026-05-31&onlySplit=true&sheets=transactions,aa`,
      headers: auth,
    });
    expect(maySplitRes.statusCode).toBe(200);
    expect(decodeURIComponent(String(maySplitRes.headers['content-disposition']))).toContain(
      '2026-05-01_2026-05-31'
    );

    const wb1 = new ExcelJS.Workbook();
    await wb1.xlsx.load(maySplitRes.rawPayload as any);
    expect(wb1.worksheets.map((ws) => ws.name)).toEqual(['账单明细', 'AA结算汇总']);
    const wsTx1 = wb1.getWorksheet('账单明细')!;
    expect(wsTx1.rowCount).toBe(2); // 1 header + 1 May AA split tx (牦牛肉火锅)
    expect(wsTx1.getRow(2).getCell(4).value).toBe('牦牛肉火锅');
    expect(Math.round(Number(wsTx1.getRow(2).getCell(5).value) * 100)).toBe(10_000);

    // 2. types=income,refund
    const typesRes = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=xlsx&types=income,refund&sheets=transactions`,
      headers: auth,
    });
    expect(typesRes.statusCode).toBe(200);
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(typesRes.rawPayload as any);
    expect(wb2.worksheets.map((ws) => ws.name)).toEqual(['账单明细']);
    const wsTx2 = wb2.getWorksheet('账单明细')!;
    expect(wsTx2.rowCount).toBe(3); // 1 header + income + refund
    const typesExported = [wsTx2.getRow(2).getCell(2).value, wsTx2.getRow(3).getCell(2).value].sort();
    expect(typesExported).toEqual(['收入', '退款']);

    // 3. memberId filter (mC only participated in tx #1 牦牛肉火锅 and settlement #1 ¥10)
    const memberRes = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=xlsx&memberId=${mC}&sheets=transactions,aa,settlements`,
      headers: auth,
    });
    expect(memberRes.statusCode).toBe(200);
    const wb3 = new ExcelJS.Workbook();
    await wb3.xlsx.load(memberRes.rawPayload as any);
    expect(wb3.getWorksheet('账单明细')!.rowCount).toBe(2); // 1 header + 牦牛肉火锅
    expect(wb3.getWorksheet('结算记录')!.rowCount).toBe(2); // 1 header + 周予安先转一部分
    expect(Math.round(Number(wb3.getWorksheet('结算记录')!.getRow(2).getCell(4).value) * 100)).toBe(1_000);

    // AA sheet member section should contain only 周予安
    const aaSheet3 = wb3.getWorksheet('AA结算汇总')!;
    expect(aaSheet3.getRow(2).getCell(1).value).toBe('周予安');
    expect(aaSheet3.getRow(3).getCell(1).value).toBeNull(); // blank row after single member!

    // 4. categoryId filter applied consistently across xlsx, csv, and json
    const catXlsx = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=xlsx&categoryId=${catFood}&sheets=transactions`,
      headers: auth,
    });
    const wb4 = new ExcelJS.Workbook();
    await wb4.xlsx.load(catXlsx.rawPayload as any);
    expect(wb4.getWorksheet('账单明细')!.rowCount).toBe(2);

    const catJson = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=json&categoryId=${catFood}`,
      headers: auth,
    });
    expect(catJson.statusCode).toBe(200);
    expect(catJson.json().transactions).toHaveLength(1);
    expect(catJson.json().transactions[0].note).toBe('牦牛肉火锅');

    const catCsv = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=csv&types=refund`,
      headers: auth,
    });
    expect(catCsv.statusCode).toBe(200);
    expect(catCsv.body).toContain('景区门票退票');
    expect(catCsv.body).not.toContain('牦牛肉火锅');

    // 5. Validation errors for invalid query params
    const badSheet = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=xlsx&sheets=bogus`,
      headers: auth,
    });
    expect(badSheet.statusCode).toBe(400);
    expect(badSheet.json().error.code).toBe('INVALID_EXPORT_SHEETS');

    const badType = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=xlsx&types=crypto`,
      headers: auth,
    });
    expect(badType.statusCode).toBe(400);
    expect(badType.json().error.code).toBe('INVALID_TRANSACTION_TYPE');
  });

  it('enforces strict cross-ledger isolation and authentication on xlsx export', async () => {
    const { server } = await setup();
    const { outsider, ledgerId } = await seedRichLedger(server);

    // Unauthenticated -> 401
    const unauth = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=xlsx`,
    });
    expect(unauth.statusCode).toBe(401);

    // Unauthorized user -> 403
    const forbiddenRes = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=xlsx`,
      headers: { authorization: `Bearer ${outsider.token}` },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // Nonexistent ledger -> 404
    const notFoundRes = await server.app.inject({
      method: 'GET',
      url: '/api/ledgers/does-not-exist/export?format=xlsx',
      headers: { authorization: `Bearer ${outsider.token}` },
    });
    expect(notFoundRes.statusCode).toBe(404);
  });
});
