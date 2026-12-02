import type { DatabaseSync } from 'node:sqlite';
import { computeLedgerBalances, formatCents } from '@bookisle/core';
import { withTransaction } from '../db/database.js';
import type { AuthUser } from '../middleware/auth.js';
import { newId, pickAvatarColor } from '../utils/crypto.js';
import { nowIso } from '../utils/dates.js';
import { listLedgerSplitTransactions } from './aaEngine.js';
import { recordAuditLog } from './audit.js';
import { createLedgerWithDefaults, type LedgerDto, type LedgerMemberDto } from './ledgerService.js';
import { createTransaction } from './transactionService.js';

function currentMonthDayIso(day: number, hour = 12, minute = 0): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const clampedDay = Math.min(Math.max(day, 1), 28);
  return new Date(Date.UTC(year, month, clampedDay, hour, minute, 0, 0)).toISOString();
}

function nextMonthDayStr(day: number): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1; // next month (Date.UTC handles overflow cleanly)
  const clampedDay = Math.min(Math.max(day, 1), 28);
  return new Date(Date.UTC(year, month, clampedDay)).toISOString().slice(0, 10);
}

export function createDemoLedger(
  db: DatabaseSync,
  user: AuthUser
): { ledger: LedgerDto; members: LedgerMemberDto[] } {
  return withTransaction(db, () => {
    const { ledger, ownerMember, seeded } = createLedgerWithDefaults(db, {
      name: '合租与生活 AA账本',
      type: 'family',
      currency: 'CNY',
      description: '本月合租与日常收支完整演示账本，包含多人代付、多种 AA 分账与报销场景',
      icon: 'home',
      user,
      auditSummary: '生成「合租与生活 AA账本」整月演示账本',
    });

    const ts = nowIso();

    // Give default accounts realistic opening balances so account overview looks natural
    const wechatId = seeded.accountsByName['微信'];
    const alipayId = seeded.accountsByName['支付宝'];
    const bankId = seeded.accountsByName['银行卡'];
    const cashId = seeded.accountsByName['现金'];

    const setInitialBal = db.prepare(
      'UPDATE accounts SET initial_balance_cents = ? WHERE id = ? AND ledger_id = ?'
    );
    setInitialBal.run(2_500_000, bankId, ledger.id);
    setInitialBal.run(320_000, wechatId, ledger.id);
    setInitialBal.run(480_000, alipayId, ledger.id);
    setInitialBal.run(60_000, cashId, ledger.id);

    // Add 3 virtual roommate companions (4 members total)
    const companions = [
      { displayName: '林知夏', role: 'editor' as const, color: '#0284C7' },
      { displayName: '陈景行', role: 'editor' as const, color: '#D97706' },
      { displayName: '周予安', role: 'editor' as const, color: '#7C3AED' },
    ];

    const createdMembers: LedgerMemberDto[] = [ownerMember];
    const insertMember = db.prepare(
      `INSERT INTO ledger_members (
        id, ledger_id, user_id, display_name, role, is_virtual, avatar_color, status, joined_at, updated_at
      ) VALUES (?, ?, NULL, ?, ?, 1, ?, 'active', ?, ?)`
    );

    for (const c of companions) {
      const mId = newId();
      insertMember.run(
        mId,
        ledger.id,
        c.displayName,
        c.role,
        c.color || pickAvatarColor(c.displayName),
        ts,
        ts
      );
      createdMembers.push({
        id: mId,
        ledgerId: ledger.id,
        userId: null,
        username: null,
        email: null,
        displayName: c.displayName,
        role: c.role,
        isVirtual: true,
        avatarColor: c.color,
        status: 'active',
        joinedAt: ts,
      });
    }

    const [mSelf, mLin, mChen, mZhou] = createdMembers;

    // Seed 6 tags
    const tagDefs = [
      { name: '房租', color: '#0F766E' },
      { name: '日用品', color: '#0284C7' },
      { name: '聚餐', color: '#E11D48' },
      { name: '水电', color: '#0D9488' },
      { name: '可报销', color: '#D97706' },
      { name: '固定支出', color: '#64748B' },
    ];
    const tagsByName: Record<string, string> = {};
    const insertTag = db.prepare(
      'INSERT INTO tags (id, ledger_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)'
    );
    for (const t of tagDefs) {
      const id = newId();
      insertTag.run(id, ledger.id, t.name, t.color, ts);
      tagsByName[t.name] = id;
    }

    const actor = {
      userId: user.id,
      memberId: mSelf.id,
      displayName: user.displayName,
    };

    const catStay = seeded.expenseCategoriesByName['住宿旅行'];
    const catFood = seeded.expenseCategoriesByName['餐饮美食'];
    const catDaily = seeded.expenseCategoriesByName['居家日用'];
    const catTransport = seeded.expenseCategoriesByName['交通出行'];
    const catShopping = seeded.expenseCategoriesByName['购物消费'];
    const catFun = seeded.expenseCategoriesByName['休闲娱乐'];
    const catHealth = seeded.expenseCategoriesByName['医疗健康'];

    const catSalary = seeded.incomeCategoriesByName['工资薪金'];
    const catSide = seeded.incomeCategoriesByName['兼职副业'];
    const catRefund = seeded.incomeCategoriesByName['退款返现'];

    // === 25 Full-Month Transactions (current calendar month Days 1..28) ===
    // 1. Day 1: Multi-payer PERCENTAGE split — Monthly shared rent ¥4,800.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 480_000,
      occurredAt: currentMonthDayIso(1, 9, 30),
      note: '本月合租房租 (按房间比例分摊)',
      categoryId: catStay,
      accountId: bankId,
      tagIds: [tagsByName['房租'], tagsByName['固定支出']],
      isSplit: true,
      splitMode: 'percentage',
      payers: [
        { memberId: mSelf.id, amountCents: 300_000 },
        { memberId: mLin.id, amountCents: 180_000 },
      ],
      participants: [
        { memberId: mSelf.id, basisPoints: 3000 },
        { memberId: mLin.id, basisPoints: 3000 },
        { memberId: mChen.id, basisPoints: 2000 },
        { memberId: mZhou.id, basisPoints: 2000 },
      ],
    });

    // 2. Day 2: Personal food expense
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 4_200,
      occurredAt: currentMonthDayIso(2, 12, 15),
      note: '工作日轻食午餐',
      categoryId: catFood,
      accountId: wechatId,
      isSplit: false,
    });

    // 3. Day 3: AA EQUAL split — Utilities ¥368.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 36_800,
      occurredAt: currentMonthDayIso(3, 18, 40),
      note: '本月水电燃气缴费',
      categoryId: catDaily,
      accountId: alipayId,
      tagIds: [tagsByName['水电'], tagsByName['固定支出']],
      isSplit: true,
      splitMode: 'equal',
      payers: [{ memberId: mLin.id, amountCents: 36_800 }],
      participants: createdMembers.map((m) => ({ memberId: m.id })),
    });

    // 4. Day 4: Multi-payer EQUAL split with exact +¥0.01 Largest Remainder (¥100.00 / 3)
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 10_000,
      occurredAt: currentMonthDayIso(4, 14, 20),
      note: '手冲咖啡与甜品 (三人均摊余数示例)',
      categoryId: catFood,
      accountId: wechatId,
      tagIds: [tagsByName['聚餐']],
      isSplit: true,
      splitMode: 'equal',
      payers: [
        { memberId: mSelf.id, amountCents: 6_000 },
        { memberId: mChen.id, amountCents: 4_000 },
      ],
      participants: [
        { memberId: mSelf.id },
        { memberId: mLin.id },
        { memberId: mChen.id },
      ],
    });

    // 5. Day 5: Personal salary income ¥14,500.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'income',
      amountCents: 1_450_000,
      occurredAt: currentMonthDayIso(5, 10, 0),
      note: '本月工资入账',
      categoryId: catSalary,
      accountId: bankId,
      isSplit: false,
    });

    // 6. Day 5: Account transfer Bank -> WeChat ¥2,000.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'transfer',
      amountCents: 200_000,
      occurredAt: currentMonthDayIso(5, 10, 30),
      note: '银行卡转入微信零钱',
      fromAccountId: bankId,
      toAccountId: wechatId,
      isSplit: false,
    });

    // 7. Day 6: AA EQUAL split — Household supplies ¥264.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 26_400,
      occurredAt: currentMonthDayIso(6, 19, 15),
      note: '抽纸洗衣液与厨房日用品采购',
      categoryId: catDaily,
      accountId: alipayId,
      tagIds: [tagsByName['日用品']],
      isSplit: true,
      splitMode: 'equal',
      payers: [{ memberId: mSelf.id, amountCents: 26_400 }],
      participants: createdMembers.map((m) => ({ memberId: m.id })),
    });

    // 8. Day 8: Personal metro commute ¥150.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 15_000,
      occurredAt: currentMonthDayIso(8, 8, 45),
      note: '地铁通勤卡充值',
      categoryId: catTransport,
      accountId: wechatId,
      isSplit: false,
    });

    // 9. Day 9: AA SHARES split (2:2:1:1) — Hotpot dinner ¥580.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 58_000,
      occurredAt: currentMonthDayIso(9, 19, 30),
      note: '周末潮汕牛肉火锅聚餐',
      categoryId: catFood,
      accountId: wechatId,
      tagIds: [tagsByName['聚餐']],
      isSplit: true,
      splitMode: 'shares',
      payers: [{ memberId: mChen.id, amountCents: 58_000 }],
      participants: [
        { memberId: mSelf.id, shares: 2 },
        { memberId: mLin.id, shares: 2 },
        { memberId: mChen.id, shares: 1 },
        { memberId: mZhou.id, shares: 1 },
      ],
    });

    // 10. Day 10: AA EXACT split — Supermarket haul ¥628.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 62_800,
      occurredAt: currentMonthDayIso(10, 16, 0),
      note: '山姆会员店合买生鲜与零食',
      categoryId: catShopping,
      accountId: alipayId,
      tagIds: [tagsByName['日用品']],
      isSplit: true,
      splitMode: 'exact',
      payers: [{ memberId: mZhou.id, amountCents: 62_800 }],
      participants: [
        { memberId: mSelf.id, exactCents: 18_800 },
        { memberId: mLin.id, exactCents: 16_000 },
        { memberId: mChen.id, exactCents: 15_000 },
        { memberId: mZhou.id, exactCents: 13_000 },
      ],
    });

    // 11. Day 12: Pending reimbursement #1 — First-aid kit ¥246.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'reimbursement',
      amountCents: 24_600,
      occurredAt: currentMonthDayIso(12, 11, 30),
      note: '团队常备药箱与急救物资采购',
      categoryId: catHealth,
      accountId: wechatId,
      reimbursementStatus: 'pending',
      tagIds: [tagsByName['可报销']],
      isSplit: false,
    });

    // 12. Day 13: Multi-payer EQUAL split — Movie & board games ¥360.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 36_000,
      occurredAt: currentMonthDayIso(13, 20, 10),
      note: '周末 IMAX 电影与桌游聚会',
      categoryId: catFun,
      accountId: wechatId,
      tagIds: [tagsByName['聚餐']],
      isSplit: true,
      splitMode: 'equal',
      payers: [
        { memberId: mLin.id, amountCents: 20_000 },
        { memberId: mZhou.id, amountCents: 16_000 },
      ],
      participants: createdMembers.map((m) => ({ memberId: m.id })),
    });

    // 13. Day 15: AA EQUAL split — Broadband internet ¥160.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 16_000,
      occurredAt: currentMonthDayIso(15, 9, 0),
      note: '千兆光纤宽带月费',
      categoryId: catDaily,
      accountId: alipayId,
      tagIds: [tagsByName['水电'], tagsByName['固定支出']],
      isSplit: true,
      splitMode: 'equal',
      payers: [{ memberId: mChen.id, amountCents: 16_000 }],
      participants: createdMembers.map((m) => ({ memberId: m.id })),
    });

    // 14. Day 16: AA INCOME split — Utility/group cashback ¥120.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'income',
      amountCents: 12_000,
      occurredAt: currentMonthDayIso(16, 13, 20),
      note: '物业缴费活动与团购返现',
      categoryId: catRefund,
      accountId: alipayId,
      tagIds: [tagsByName['水电']],
      isSplit: true,
      splitMode: 'equal',
      payers: [{ memberId: mSelf.id, amountCents: 12_000 }],
      participants: createdMembers.map((m) => ({ memberId: m.id })),
    });

    // 15. Day 17: Pending reimbursement #2 — Business trip rail & taxi ¥314.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'reimbursement',
      amountCents: 31_400,
      occurredAt: currentMonthDayIso(17, 17, 45),
      note: '客户拜访往返高铁与打车费',
      categoryId: catTransport,
      accountId: bankId,
      reimbursementStatus: 'pending',
      tagIds: [tagsByName['可报销']],
      isSplit: false,
    });

    // 16. Day 19: AA EQUAL split — Weekend camping ¥480.00 (linked to proportional refund below)
    const campingTx = createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 48_000,
      occurredAt: currentMonthDayIso(19, 18, 30),
      note: '郊野周末露营营地与装备租借',
      categoryId: catFun,
      accountId: alipayId,
      tagIds: [tagsByName['聚餐']],
      isSplit: true,
      splitMode: 'equal',
      payers: [{ memberId: mSelf.id, amountCents: 48_000 }],
      participants: createdMembers.map((m) => ({ memberId: m.id })),
    });

    // 17. Day 20: Proportional AA REFUND split linked to campingTx ¥60.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'refund',
      amountCents: 6_000,
      occurredAt: currentMonthDayIso(20, 10, 15),
      note: '露营装备团购立减退差价',
      categoryId: catRefund,
      accountId: alipayId,
      relatedTransactionId: campingTx.id,
      isSplit: true,
      proportionalRefund: true,
      payers: [{ memberId: mSelf.id, amountCents: 6_000 }],
    });

    // 18. Day 22: Multi-payer EQUAL split — Carpool fuel & tolls ¥220.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 22_000,
      occurredAt: currentMonthDayIso(22, 14, 10),
      note: '周边游拼车油费与高速过路费',
      categoryId: catTransport,
      accountId: wechatId,
      isSplit: true,
      splitMode: 'equal',
      payers: [
        { memberId: mChen.id, amountCents: 14_000 },
        { memberId: mZhou.id, amountCents: 8_000 },
      ],
      participants: createdMembers.map((m) => ({ memberId: m.id })),
    });

    // 19. Day 24: Personal groceries ¥218.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 21_800,
      occurredAt: currentMonthDayIso(24, 12, 40),
      note: '生鲜买菜与当季水果',
      categoryId: catFood,
      accountId: wechatId,
      tagIds: [tagsByName['日用品']],
      isSplit: false,
    });

    // 20. Day 24: Personal home shopping ¥520.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 52_000,
      occurredAt: currentMonthDayIso(24, 19, 50),
      note: '换季家居收纳与衣物',
      categoryId: catShopping,
      accountId: alipayId,
      isSplit: false,
    });

    // 21. Day 25: Reimbursed reimbursement — Team review lunch ¥366.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'reimbursement',
      amountCents: 36_600,
      occurredAt: currentMonthDayIso(25, 15, 0),
      note: '团队项目复盘工作餐',
      categoryId: catFood,
      accountId: bankId,
      reimbursementStatus: 'reimbursed',
      tagIds: [tagsByName['可报销']],
      isSplit: false,
    });

    // 22. Day 26: Personal dental checkup ¥180.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 18_000,
      occurredAt: currentMonthDayIso(26, 11, 20),
      note: '口腔洁牙与常规体检',
      categoryId: catHealth,
      accountId: bankId,
      isSplit: false,
    });

    // 23. Day 27: Personal freelance income ¥1,800.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'income',
      amountCents: 180_000,
      occurredAt: currentMonthDayIso(27, 16, 40),
      note: '周末设计顾问费',
      categoryId: catSide,
      accountId: alipayId,
      isSplit: false,
    });

    // 24. Day 28: AA EQUAL split — Water delivery & housekeeping ¥200.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 20_000,
      occurredAt: currentMonthDayIso(28, 18, 0),
      note: '桶装水与月末保洁上门费',
      categoryId: catDaily,
      accountId: wechatId,
      tagIds: [tagsByName['日用品']],
      isSplit: true,
      splitMode: 'equal',
      payers: [{ memberId: mLin.id, amountCents: 20_000 }],
      participants: createdMembers.map((m) => ({ memberId: m.id })),
    });

    // 25. Day 28: Personal bakery & breakfast ¥180.00
    createTransaction(db, ledger.id, 'CNY', actor, {
      type: 'expense',
      amountCents: 18_000,
      occurredAt: currentMonthDayIso(28, 20, 0),
      note: '烘焙面包与早餐鲜奶',
      categoryId: catFood,
      accountId: cashId,
      isSplit: false,
    });

    // === 2 Realistic Settlements (1 partial + 1 exact full settlement) ===
    const splitTxs = listLedgerSplitTransactions(db, ledger.id);
    const preSettleSummary = computeLedgerBalances(
      splitTxs,
      [],
      createdMembers.map((m) => ({ id: m.id, displayName: m.displayName }))
    );
    const linBalanceCents =
      preSettleSummary.members.find((m) => m.memberId === mLin.id)?.netBalanceCents ?? 0;

    const insertSettlement = db.prepare(
      `INSERT INTO settlements (
        id, ledger_id, from_member_id, to_member_id, amount_cents, settled_at, note, created_by_user_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    // Settlement 1 (Day 18): Partial settlement — 陈景行 pays owner ¥300.00
    const settlement1Id = newId();
    insertSettlement.run(
      settlement1Id,
      ledger.id,
      mChen.id,
      mSelf.id,
      30_000,
      currentMonthDayIso(18, 21, 0),
      '陈景行先结部分房租与聚餐费',
      user.id,
      ts
    );
    recordAuditLog(db, {
      ledgerId: ledger.id,
      actorUserId: user.id,
      actorMemberId: mSelf.id,
      actorName: user.displayName,
      action: 'settlement.create',
      entityType: 'settlement',
      entityId: settlement1Id,
      summary: `${mChen.displayName} 向 ${mSelf.displayName} 部分结算 ¥300.00`,
      detail: { fromMemberId: mChen.id, toMemberId: mSelf.id, amountCents: 30_000 },
    });

    // Settlement 2 (Day 26): Full settlement clearing 林知夏's exact net receivable to ¥0.00
    const fullSettleCents = linBalanceCents > 0 ? linBalanceCents : 20_000;
    const settlement2Id = newId();
    insertSettlement.run(
      settlement2Id,
      ledger.id,
      mZhou.id,
      mLin.id,
      fullSettleCents,
      currentMonthDayIso(26, 20, 30),
      '周予安结清林知夏本月应收款项',
      user.id,
      ts
    );
    recordAuditLog(db, {
      ledgerId: ledger.id,
      actorUserId: user.id,
      actorMemberId: mSelf.id,
      actorName: user.displayName,
      action: 'settlement.create',
      entityType: 'settlement',
      entityId: settlement2Id,
      summary: `${mZhou.displayName} 向 ${mLin.displayName} 全额结算 ${formatCents(fullSettleCents)}`,
      detail: { fromMemberId: mZhou.id, toMemberId: mLin.id, amountCents: fullSettleCents },
    });

    // === 3 Recurring Rules ===
    const insertRecurring = db.prepare(
      `INSERT INTO recurring_rules (
        id, ledger_id, name, type, amount_cents, category_id, account_id, to_account_id,
        frequency, interval_count, day_of_month, day_of_week, next_run_date, end_date,
        is_active, note, tag_ids_json, is_split, split_config_json, last_run_at,
        created_by_user_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'monthly', 1, ?, NULL, ?, NULL, 1, ?, ?, ?, ?, NULL, ?, ?, ?)`
    );

    const rentSplitConfig = JSON.stringify({
      splitMode: 'percentage',
      payers: [
        { memberId: mSelf.id, amountCents: 300_000 },
        { memberId: mLin.id, amountCents: 180_000 },
      ],
      participants: [
        { memberId: mSelf.id, basisPoints: 3000 },
        { memberId: mLin.id, basisPoints: 3000 },
        { memberId: mChen.id, basisPoints: 2000 },
        { memberId: mZhou.id, basisPoints: 2000 },
      ],
    });

    const broadbandSplitConfig = JSON.stringify({
      splitMode: 'equal',
      payers: [{ memberId: mChen.id, amountCents: 16_000 }],
      participants: createdMembers.map((m) => ({ memberId: m.id })),
    });

    insertRecurring.run(
      newId(),
      ledger.id,
      '每月合租房租',
      'expense',
      480_000,
      catStay,
      bankId,
      1,
      nextMonthDayStr(1),
      '每月 1 日合租房租按比例分摊',
      JSON.stringify([tagsByName['房租'], tagsByName['固定支出']]),
      1,
      rentSplitConfig,
      user.id,
      ts,
      ts
    );

    insertRecurring.run(
      newId(),
      ledger.id,
      '每月千兆宽带',
      'expense',
      16_000,
      catDaily,
      alipayId,
      15,
      nextMonthDayStr(15),
      '每月 15 日宽带费四人平摊',
      JSON.stringify([tagsByName['水电'], tagsByName['固定支出']]),
      1,
      broadbandSplitConfig,
      user.id,
      ts,
      ts
    );

    insertRecurring.run(
      newId(),
      ledger.id,
      '每月工资入账',
      'income',
      1_450_000,
      catSalary,
      bankId,
      5,
      nextMonthDayStr(5),
      '每月固定薪资入账',
      JSON.stringify([]),
      0,
      null,
      user.id,
      ts,
      ts
    );

    // === 4 Quick Templates ===
    const templates = [
      {
        name: '合租房租 ¥4800',
        type: 'expense',
        amountCents: 480_000,
        categoryId: catStay,
        accountId: bankId,
        note: '本月合租房租',
        tagIds: [tagsByName['房租'], tagsByName['固定支出']],
        isSplit: true,
        splitConfigJson: rentSplitConfig,
      },
      {
        name: '日用品均摊 ¥120',
        type: 'expense',
        amountCents: 12_000,
        categoryId: catDaily,
        accountId: alipayId,
        note: '合租日用品采购',
        tagIds: [tagsByName['日用品']],
        isSplit: true,
        splitConfigJson: JSON.stringify({
          splitMode: 'equal',
          payers: [{ memberId: mSelf.id, amountCents: 12_000 }],
          participants: createdMembers.map((m) => ({ memberId: m.id })),
        }),
      },
      {
        name: '工作日午餐 ¥38',
        type: 'expense',
        amountCents: 3_800,
        categoryId: catFood,
        accountId: wechatId,
        note: '工作日午餐',
        tagIds: [],
        isSplit: false,
        splitConfigJson: null,
      },
      {
        name: '打车出行 ¥35',
        type: 'expense',
        amountCents: 3_500,
        categoryId: catTransport,
        accountId: alipayId,
        note: '市内打车',
        tagIds: [],
        isSplit: false,
        splitConfigJson: null,
      },
    ];

    const insertTpl = db.prepare(
      `INSERT INTO quick_templates (
        id, ledger_id, name, type, amount_cents, category_id, account_id, to_account_id,
        note, tag_ids_json, is_split, split_config_json, sort_order, created_by_user_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    templates.forEach((tpl, idx) => {
      insertTpl.run(
        newId(),
        ledger.id,
        tpl.name,
        tpl.type,
        tpl.amountCents,
        tpl.categoryId,
        tpl.accountId,
        tpl.note,
        JSON.stringify(tpl.tagIds),
        tpl.isSplit ? 1 : 0,
        tpl.splitConfigJson,
        idx,
        user.id,
        ts,
        ts
      );
    });

    ledger.memberCount = createdMembers.length;
    ledger.transactionCount = 25;

    return { ledger, members: createdMembers };
  });
}
