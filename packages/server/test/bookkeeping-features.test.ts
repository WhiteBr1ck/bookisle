import { afterEach, describe, expect, it } from 'vitest';
import { createTestServer, registerUser, type TestContext } from './helpers.js';

describe('Bookkeeping Core, Batch Edit, Calendar, Attachments, Recurring, Export & Demo Seed', () => {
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

  it('handles all 5 transaction types, search/filters, batch edit, calendar, and summary math accurately', async () => {
    const { server } = await setup();
    const user = await registerUser(server, {
      username: 'bookkeeper',
      displayName: '记账达人',
      password: 'Password123!',
    });
    const ledgerId = user.defaultLedger.id;
    const auth = { authorization: `Bearer ${user.token}` };

    const detail = (await server.app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}`, headers: auth })).json();
    const cashAcc = detail.accounts.find((a: any) => a.name === '现金');
    const bankAcc = detail.accounts.find((a: any) => a.name === '银行卡');
    const foodCat = detail.categories.find((c: any) => c.name === '餐饮美食');
    const travelCat = detail.categories.find((c: any) => c.name === '交通出行');
    const salaryCat = detail.categories.find((c: any) => c.name === '工资薪金');
    const refundCat = detail.categories.find((c: any) => c.name === '退款返现');

    // Set initial balance on bank account (¥10,000.00)
    await server.app.inject({
      method: 'PATCH',
      url: `/api/ledgers/${ledgerId}/accounts/${bankAcc.id}`,
      headers: auth,
      payload: { initialBalanceCents: 1_000_000 },
    });

    // Create tags
    const tagWork = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/tags`,
        headers: auth,
        payload: { name: '差旅' },
      })
    ).json().tag;
    const tagUrgent = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/tags`,
        headers: auth,
        payload: { name: '重点' },
      })
    ).json().tag;

    // 1. Income: ¥5,000.00 to bank
    const txIncome = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/transactions`,
        headers: auth,
        payload: {
          type: 'income',
          amountCents: 500_000,
          occurredAt: '2026-05-01T10:00:00.000Z',
          categoryId: salaryCat.id,
          accountId: bankAcc.id,
          note: '五月工资',
        },
      })
    ).json().transaction;

    // 2. Expense: ¥120.50 from cash
    const txExpense = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/transactions`,
        headers: auth,
        payload: {
          type: 'expense',
          amountCents: 12_050,
          occurredAt: '2026-05-02T12:00:00.000Z',
          categoryId: foodCat.id,
          accountId: cashAcc.id,
          tagIds: [tagWork.id],
          note: '工作午餐牛肉面',
        },
      })
    ).json().transaction;

    // 3. Transfer: ¥2,000.00 from bank -> cash
    const txTransfer = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/transactions`,
        headers: auth,
        payload: {
          type: 'transfer',
          amountCents: 200_000,
          occurredAt: '2026-05-02T15:00:00.000Z',
          fromAccountId: bankAcc.id,
          toAccountId: cashAcc.id,
          note: 'ATM 取现',
        },
      })
    ).json().transaction;
    expect(txTransfer.type).toBe('transfer');

    // 4. Refund: ¥20.50 to cash linked to txExpense
    const txRefund = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/transactions`,
        headers: auth,
        payload: {
          type: 'refund',
          amountCents: 2_050,
          occurredAt: '2026-05-03T09:00:00.000Z',
          categoryId: refundCat.id,
          accountId: cashAcc.id,
          relatedTransactionId: txExpense.id,
          note: '满减退差价',
        },
      })
    ).json().transaction;
    expect(txRefund.relatedTransactionId).toBe(txExpense.id);

    // 5. Reimbursement (pending): ¥350.00 from bank
    const txReimb = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/transactions`,
        headers: auth,
        payload: {
          type: 'reimbursement',
          amountCents: 35_000,
          occurredAt: '2026-05-03T18:00:00.000Z',
          categoryId: travelCat.id,
          accountId: bankAcc.id,
          reimbursementStatus: 'pending',
          note: '高铁出差车票',
        },
      })
    ).json().transaction;
    expect(txReimb.reimbursementStatus).toBe('pending');

    // Search & filter checks
    const searchRes = (
      await server.app.inject({
        method: 'GET',
        url: `/api/ledgers/${ledgerId}/transactions?q=${encodeURIComponent('牛肉面')}&tagId=${tagWork.id}`,
        headers: auth,
      })
    ).json();
    expect(searchRes.total).toBe(1);
    expect(searchRes.items[0].id).toBe(txExpense.id);

    // Calendar View check for 2026-05 (transfers excluded from daily income/expense!)
    const calRes = (
      await server.app.inject({
        method: 'GET',
        url: `/api/ledgers/${ledgerId}/calendar?month=2026-05`,
        headers: auth,
      })
    ).json();
    expect(calRes.month).toBe('2026-05');
    expect(calRes.totalIncomeCents).toBe(500_000 + 2_050);
    expect(calRes.totalExpenseCents).toBe(12_050 + 35_000);
    expect(calRes.netCents).toBe(502_050 - 47_050);

    const day2 = calRes.days.find((d: any) => d.date === '2026-05-02');
    expect(day2.count).toBe(2); // expense + transfer
    expect(day2.expenseCents).toBe(12_050); // transfer NOT counted as expense
    expect(day2.incomeCents).toBe(0);

    // Summary check (account balances & pending reimbursements)
    const sumRes = (
      await server.app.inject({
        method: 'GET',
        url: `/api/ledgers/${ledgerId}/summary?startDate=2026-05-01&endDate=2026-05-31`,
        headers: auth,
      })
    ).json();
    expect(sumRes.pendingReimbursements.count).toBe(1);
    expect(sumRes.pendingReimbursements.totalCents).toBe(35_000);

    const bankBal = sumRes.byAccount.find((a: any) => a.accountId === bankAcc.id).currentBalanceCents;
    // 1,000,000 + 500,000 (income) - 200,000 (transfer out) - 35,000 (reimbursement) = 1,265,000
    expect(bankBal).toBe(1_265_000);
    const cashBal = sumRes.byAccount.find((a: any) => a.accountId === cashAcc.id).currentBalanceCents;
    // 0 - 12,050 (expense) + 200,000 (transfer in) + 2,050 (refund) = 190,000
    expect(cashBal).toBe(190_000);

    // Atomic Batch Edit: change category + add tag + mark reimbursed
    const batchRes = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions/batch-edit`,
      headers: auth,
      payload: {
        transactionIds: [txExpense.id, txReimb.id],
        categoryId: travelCat.id,
        addTagIds: [tagUrgent.id],
        removeTagIds: [tagWork.id],
        reimbursementStatus: 'reimbursed',
      },
    });
    expect(batchRes.statusCode).toBe(200);
    expect(batchRes.json().affectedCount).toBe(2);
    const updatedExp = batchRes.json().transactions.find((t: any) => t.id === txExpense.id);
    expect(updatedExp.categoryId).toBe(travelCat.id);
    expect(updatedExp.tagIds).toEqual([tagUrgent.id]);
    expect(updatedExp.reimbursementStatus).toBe('reimbursed');

    // Batch Delete
    const batchDel = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/transactions/batch-edit`,
      headers: auth,
      payload: {
        transactionIds: [txIncome.id],
        delete: true,
      },
    });
    expect(batchDel.statusCode).toBe(200);
    expect(batchDel.json().deleted).toBe(true);

    // Export JSON & CSV
    const jsonExport = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=json`,
      headers: auth,
    });
    expect(jsonExport.statusCode).toBe(200);
    expect(jsonExport.json().transactions.length).toBe(4);
    expect(jsonExport.json().aaSummary.balanced).toBe(true);

    const csvExport = await server.app.inject({
      method: 'GET',
      url: `/api/ledgers/${ledgerId}/export?format=csv`,
      headers: auth,
    });
    expect(csvExport.statusCode).toBe(200);
    expect(csvExport.headers['content-type']).toContain('text/csv');
    expect(csvExport.body.startsWith('\uFEFF')).toBe(true);
    expect(csvExport.body).toContain('120.50');
  });

  it('handles attachments with MIME allowlist, 5MB limit, and cross-ledger protection', async () => {
    const { server } = await setup();
    const alice = await registerUser(server, {
      username: 'att_alice',
      displayName: 'Alice',
      password: 'Password123!',
    });
    const bob = await registerUser(server, {
      username: 'att_bob',
      displayName: 'Bob',
      password: 'Password123!',
    });
    const ledgerId = alice.defaultLedger.id;
    const authAlice = { authorization: `Bearer ${alice.token}` };
    const authBob = { authorization: `Bearer ${bob.token}` };

    // Valid base64 PNG upload
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const uploadJson = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/attachments`,
      headers: authAlice,
      payload: {
        filename: 'receipt.png',
        mimeType: 'image/png',
        dataBase64: pngBytes.toString('base64'),
      },
    });
    expect(uploadJson.statusCode).toBe(201);
    const att = uploadJson.json().attachment;
    expect(att.sizeBytes).toBe(pngBytes.length);

    // Download authorized
    const dlRes = await server.app.inject({
      method: 'GET',
      url: att.url,
      headers: authAlice,
    });
    expect(dlRes.statusCode).toBe(200);
    expect(dlRes.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(dlRes.rawPayload, pngBytes)).toBe(0);

    // Cross-ledger download blocked (403)
    const bobDl = await server.app.inject({
      method: 'GET',
      url: att.url,
      headers: authBob,
    });
    expect(bobDl.statusCode).toBe(403);

    // Raw binary PDF upload
    const pdfBytes = Buffer.from('%PDF-1.4\n%BookIsle test\n');
    const uploadRaw = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/attachments?filename=invoice.pdf`,
      headers: {
        ...authAlice,
        'content-type': 'application/pdf',
      },
      payload: pdfBytes,
    });
    expect(uploadRaw.statusCode).toBe(201);
    expect(uploadRaw.json().attachment.mimeType).toBe('application/pdf');

    // Disallowed MIME rejected
    const badMime = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/attachments`,
      headers: authAlice,
      payload: {
        filename: 'evil.html',
        mimeType: 'text/html',
        dataBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
      },
    });
    expect(badMime.statusCode).toBe(400);
    expect(badMime.json().error.code).toBe('UNSUPPORTED_MIME_TYPE');

    // > 5MB rejected with 413
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 16, 0x41);
    const tooLargeRes = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/attachments?filename=big.png`,
      headers: {
        ...authAlice,
        'content-type': 'image/png',
      },
      payload: oversized,
    });
    expect(tooLargeRes.statusCode).toBe(413);
  });

  it('executes recurring rules idempotently, manages templates, and seeds demo ledger without middle dots', async () => {
    const { server } = await setup();
    const user = await registerUser(server, {
      username: 'rec_user',
      displayName: '林晚秋',
      password: 'Password123!',
    });
    const ledgerId = user.defaultLedger.id;
    const auth = { authorization: `Bearer ${user.token}` };

    // Create a due recurring rule (2 monthly occurrences due by 2026-03-10)
    const recRes = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/recurring`,
      headers: auth,
      payload: {
        name: '房租月付',
        type: 'expense',
        amountCents: 350_000,
        frequency: 'monthly',
        interval: 1,
        nextRunDate: '2026-01-31',
        endDate: '2026-03-31',
        note: '自动扣缴房租',
      },
    });
    expect(recRes.statusCode).toBe(201);

    // Run due up to 2026-03-15 -> generates 2026-01-31 and 2026-02-28 (clamped!)
    const run1 = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/recurring/run-due`,
      headers: auth,
      payload: { upToDate: '2026-03-15' },
    });
    expect(run1.statusCode).toBe(200);
    expect(run1.json().generatedCount).toBe(2);
    expect(run1.json().updatedRules[0].nextRunDate).toBe('2026-03-28');

    // Second call is strictly idempotent -> 0 new transactions
    const run2 = await server.app.inject({
      method: 'POST',
      url: `/api/ledgers/${ledgerId}/recurring/run-due`,
      headers: auth,
      payload: { upToDate: '2026-03-15' },
    });
    expect(run2.statusCode).toBe(200);
    expect(run2.json().generatedCount).toBe(0);

    // Quick templates CRUD + reorder
    const t1 = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/templates`,
        headers: auth,
        payload: { name: '早餐咖啡', type: 'expense', amountCents: 1800 },
      })
    ).json().template;
    const t2 = (
      await server.app.inject({
        method: 'POST',
        url: `/api/ledgers/${ledgerId}/templates`,
        headers: auth,
        payload: { name: '地铁通勤', type: 'expense', amountCents: 600 },
      })
    ).json().template;

    const reorderRes = await server.app.inject({
      method: 'PUT',
      url: `/api/ledgers/${ledgerId}/templates/reorder`,
      headers: auth,
      payload: { ids: [t2.id, t1.id] },
    });
    expect(reorderRes.statusCode).toBe(200);

    const listTpl = (
      await server.app.inject({ method: 'GET', url: `/api/ledgers/${ledgerId}/templates`, headers: auth })
    ).json().templates;
    expect(listTpl.map((t: any) => t.id)).toEqual([t2.id, t1.id]);

    // Demo Seed Ledger (full current calendar month, 25 tx, all 5 types, 7 expense categories, 2 settlements, 3 recurring, 4 templates)
    const demoRes = await server.app.inject({
      method: 'POST',
      url: '/api/ledgers/demo',
      headers: auth,
    });
    expect(demoRes.statusCode).toBe(201);
    const demoLedger = demoRes.json().ledger;
    expect(demoLedger.name).toBe('合租与生活 AA账本');
    expect(demoLedger.name).not.toContain('·');
    expect(demoRes.json().members.length).toBe(4);

    // Verify all transactions fall inside current calendar month and cover all 5 types + 7 expense categories
    const currentMonth = new Date().toISOString().slice(0, 7);
    const demoCal = (
      await server.app.inject({
        method: 'GET',
        url: `/api/ledgers/${demoLedger.id}/calendar?month=${currentMonth}`,
        headers: auth,
      })
    ).json();
    const allDemoTxs = demoCal.days.flatMap((d: any) => d.transactions);
    expect(allDemoTxs.length).toBe(25);
    expect(new Set(allDemoTxs.map((t: any) => t.type))).toEqual(
      new Set(['expense', 'income', 'transfer', 'refund', 'reimbursement'])
    );

    const demoSummary = (
      await server.app.inject({
        method: 'GET',
        url: `/api/ledgers/${demoLedger.id}/summary`,
        headers: auth,
      })
    ).json();
    expect(demoSummary.byCategory.filter((c: any) => c.type === 'expense').length).toBe(7);
    expect(demoSummary.pendingReimbursements.count).toBe(2);

    // Verify demo ledger AA math is strictly balanced with 1 partial + 1 full settlement and active pending transfers
    const demoAA = (
      await server.app.inject({
        method: 'GET',
        url: `/api/ledgers/${demoLedger.id}/aa/summary`,
        headers: auth,
      })
    ).json();
    expect(demoAA.balanced).toBe(true);
    expect(demoAA.totalBalanceCheck).toBe(0);
    expect(demoAA.stats.splitTransactionCount).toBe(13);
    expect(demoAA.stats.settlementCount).toBe(2);
    expect(demoAA.simplifiedDebts.length).toBeGreaterThanOrEqual(2);
    expect(demoAA.members.some((m: any) => m.netBalanceCents === 0)).toBe(true);
    expect(
      new Set(allDemoTxs.filter((t: any) => t.isSplit).map((t: any) => t.splitMode))
    ).toEqual(new Set(['equal', 'percentage', 'shares', 'exact']));
    expect(
      allDemoTxs.some((t: any) => t.isSplit && t.splitResult?.remainderCents > 0)
    ).toBe(true);

    // Verify 3 recurring rules, 4 templates, 6 tags
    const demoRec = (
      await server.app.inject({ method: 'GET', url: `/api/ledgers/${demoLedger.id}/recurring`, headers: auth })
    ).json();
    expect(demoRec.rules.length).toBe(3);

    const demoTpls = (
      await server.app.inject({ method: 'GET', url: `/api/ledgers/${demoLedger.id}/templates`, headers: auth })
    ).json();
    expect(demoTpls.templates.length).toBe(4);

    const demoTags = (
      await server.app.inject({ method: 'GET', url: `/api/ledgers/${demoLedger.id}/tags`, headers: auth })
    ).json();
    expect(demoTags.tags.length).toBe(6);

    // Verify ZERO middle dots in demo audit logs or transaction notes
    for (const tx of allDemoTxs) {
      expect(tx.note).not.toMatch(/[\u00B7\u30FB]/);
    }
    const demoLogs = (
      await server.app.inject({
        method: 'GET',
        url: `/api/ledgers/${demoLedger.id}/audit-logs`,
        headers: auth,
      })
    ).json();
    expect(demoLogs.total).toBeGreaterThan(0);
    for (const log of demoLogs.items) {
      expect(log.summary).not.toMatch(/[\u00B7\u30FB]/);
    }
  });
});
