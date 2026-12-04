import type { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  BookIsleMathError,
  assertPositiveCents,
  centsToDecimalString,
  formatCents,
  parsePercentToBasisPoints,
  parseYuanToCents,
  type MemberRole,
  type ReimbursementStatus,
  type Settlement,
  type SplitMode,
  type SplitPayer,
  type TransactionType,
} from '@bookisle/core';
import { z } from 'zod';
import { withTransaction } from '../db/database.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { ROLE_RANK } from '../middleware/auth.js';
import { computeLedgerAASummary } from '../services/aaEngine.js';
import { recordAuditLog } from '../services/audit.js';
import {
  listLedgerMembers,
  listUserLedgers,
  type LedgerDto,
  type LedgerMemberDto,
} from '../services/ledgerService.js';
import type { SSEHub } from '../services/sseHub.js';
import {
  createTransaction,
  hydrateTransactionRows,
  type SplitParticipantPayload,
} from '../services/transactionService.js';
import { newId } from '../utils/crypto.js';
import { monthBounds, normalizeOccurredAt, nowIso } from '../utils/dates.js';

const SELF_ALIASES = new Set(['我', 'me', 'self', 'myself', '本人']);

const txTypeSchema = z.enum(['expense', 'income', 'transfer', 'refund', 'reimbursement']);
const reimbursementStatusSchema = z.enum(['none', 'pending', 'reimbursed']);
const splitModeSchema = z.enum(['equal', 'percentage', 'shares', 'exact']);
const amountInputSchema = z.union([z.string(), z.number()]);

const aiSplitPayerSchema = z.object({
  name: z.string().trim().min(1, '付款人名称不能为空'),
  amount: amountInputSchema,
});

const aiSplitParticipantObjSchema = z.object({
  name: z.string().trim().min(1, '参与成员名称不能为空'),
  percent: z.union([z.string(), z.number()]).optional(),
  basisPoints: z.number().int().min(0).max(10_000).optional(),
  shares: z.number().int().min(0).optional(),
  amount: amountInputSchema.optional(),
  exactCents: z.number().int().min(0).optional(),
});

const aiSplitSchema = z.object({
  mode: splitModeSchema.default('equal'),
  payer: z.string().trim().min(1).optional(),
  payers: z.array(aiSplitPayerSchema).min(1).optional(),
  participants: z.array(z.union([z.string().trim().min(1), aiSplitParticipantObjSchema])).min(1).optional(),
});

const aiRecordSchema = z.object({
  ledger: z.string().trim().min(1).optional(),
  type: txTypeSchema.default('expense'),
  amount: amountInputSchema,
  category: z.string().trim().min(1).optional(),
  account: z.string().trim().min(1).optional(),
  toAccount: z.string().trim().min(1).optional(),
  note: z.string().max(500).optional(),
  date: z.string().trim().min(1).optional(),
  tags: z.array(z.string().trim().min(1).max(30)).optional(),
  reimbursementStatus: reimbursementStatusSchema.optional(),
  aa: aiSplitSchema.optional(),
  split: aiSplitSchema.optional(),
});

const aiSettleSchema = z.object({
  ledger: z.string().trim().min(1).optional(),
  from: z.string().trim().min(1, '请指定付款成员 (from)'),
  to: z.string().trim().min(1, '请指定收款成员 (to)'),
  amount: amountInputSchema.optional(),
  date: z.string().trim().min(1).optional(),
  note: z.string().max(300).optional(),
});

function getRequestOrigin(req: FastifyRequest): string {
  const fwdProto = req.headers['x-forwarded-proto'];
  const proto = (Array.isArray(fwdProto) ? fwdProto[0] : fwdProto)?.split(',')[0]?.trim() || req.protocol || 'http';
  const fwdHost = req.headers['x-forwarded-host'];
  const host = (Array.isArray(fwdHost) ? fwdHost[0] : fwdHost)?.split(',')[0]?.trim() || req.headers.host || 'localhost:3480';
  return `${proto}://${host}`;
}

function buildAiDocsMarkdown(origin: string): string {
  return `# 簿屿 BookIsle AI Direct HTTP API

Base URL: \`${origin}\`

BookIsle is a self-hosted personal, family, and multi-user bookkeeping and AA bill-splitting system. All monetary math uses exact integer cents with the Largest Remainder Method (zero floating-point drift).

## Authentication (Choose Either Method)

1. **HTTP Basic Auth** (zero setup with existing account):
\`\`\`bash
curl -u "USERNAME:PASSWORD" "${origin}/api/ai/context"
\`\`\`

2. **Personal API Key** (create and revoke in Settings -> AI 接入 or \`POST /api/auth/api-keys\`):
\`\`\`bash
curl -H "X-API-Key: bk_YOUR_API_KEY" "${origin}/api/ai/context"
# or
curl -H "Authorization: Bearer bk_YOUR_API_KEY" "${origin}/api/ai/context"
\`\`\`

## Conventions

- **Amounts**: Always pass amounts in Yuan as strings or numbers (for example \`"4800"\` or \`"33.50"\`). Up to 2 decimal places.
- **Self alias**: \`"我"\`, \`"me"\`, or \`"self"\` automatically maps to the authenticated user's member entry in the active ledger.
- **Ledger selection**: Pass \`ledger\` by ID or name (for example \`"合租与生活 AA账本"\`). If omitted, AA operations prefer your latest collaborative multi-member ledger and personal operations use your default ledger.
- **Live Sync**: Every record or settlement created via \`/api/ai/*\` immediately broadcasts SSE updates to open BookIsle browsers.

## Endpoints

### 1. Discover Context (Call This First)
\`GET ${origin}/api/ai/context\` (optional query: \`?ledger=<nameOrId>\`)

Returns your ledgers, active ledger members, expense/income categories, accounts, tags, current AA member balances, and simplified debt suggestions.

### 2. Record a Bill or AA Split
\`POST ${origin}/api/ai/record\`

Single personal expense:
\`\`\`json
{
  "type": "expense",
  "amount": "38.50",
  "category": "餐饮美食",
  "account": "微信",
  "date": "2026-12-05",
  "note": "工作日午餐"
}
\`\`\`

Equal AA split (defaults to all ledger members when \`participants\` is omitted):
\`\`\`json
{
  "ledger": "合租与生活 AA账本",
  "type": "expense",
  "amount": "4800",
  "category": "住宿旅行",
  "note": "本月房租",
  "aa": {
    "mode": "equal",
    "payer": "我"
  }
}
\`\`\`

Multi-payer AA split with custom mode (\`equal\` | \`percentage\` | \`shares\` | \`exact\`):
\`\`\`json
{
  "ledger": "合租与生活 AA账本",
  "type": "expense",
  "amount": "100",
  "category": "餐饮美食",
  "note": "下午茶咖啡",
  "aa": {
    "mode": "equal",
    "payers": [
      { "name": "我", "amount": "60" },
      { "name": "陈景行", "amount": "40" }
    ],
    "participants": ["我", "林知夏", "陈景行"]
  }
}
\`\`\`

Percentage, shares, exact, and income splits:
- \`percentage\`: \`participants: [{ "name": "我", "percent": "40%" }, { "name": "林知夏", "percent": "60%" }]\` (must sum to 100%)
- \`shares\`: \`participants: [{ "name": "我", "shares": 2 }, { "name": "林知夏", "shares": 1 }]\`
- \`exact\`: \`participants: [{ "name": "我", "amount": "70" }, { "name": "林知夏", "amount": "30" }]\`
- \`income\` split: set \`"type": "income"\` with \`aa\` (payers act as receivers, participants act as beneficiaries)

### 3. Query Summary and Recent Transactions
\`GET ${origin}/api/ai/summary?ledger=<nameOrId>&month=YYYY-MM&year=YYYY&q=<keyword>&limit=20\`

Returns totals (\`incomeYuan\`, \`expenseYuan\`, \`netYuan\`, \`count\`), \`byCategory\`, \`aaBalances\`, \`simplifiedDebts\`, and matching \`transactions\`.

### 4. Record an AA Settlement
\`POST ${origin}/api/ai/settle\`

Omit \`amount\` to automatically settle the exact current simplified debt between \`from\` and \`to\`, or pass \`amount\` for a partial settlement:
\`\`\`json
{
  "ledger": "合租与生活 AA账本",
  "from": "陈景行",
  "to": "我",
  "amount": "300",
  "note": "微信转账结算"
}
\`\`\`
`;
}

function parsePositiveYuan(input: string | number, fieldLabel = '金额'): number {
  try {
    const cents = parseYuanToCents(typeof input === 'number' ? String(input) : input);
    assertPositiveCents(cents, fieldLabel);
    return cents;
  } catch (err) {
    if (err instanceof BookIsleMathError) {
      throw badRequest(`${fieldLabel}格式或数值无效: ${err.message}`, err.code);
    }
    throw err;
  }
}

function parseNonNegativeYuan(input: string | number, fieldLabel = '金额'): number {
  try {
    const cents = parseYuanToCents(typeof input === 'number' ? String(input) : input);
    if (cents < 0) {
      throw badRequest(`${fieldLabel}不能为负数`, 'NEGATIVE_AMOUNT');
    }
    return cents;
  } catch (err) {
    if (err instanceof BookIsleMathError) {
      throw badRequest(`${fieldLabel}格式或数值无效: ${err.message}`, err.code);
    }
    throw err;
  }
}

function resolveUserLedgerForAi(
  db: DatabaseSync,
  userId: string,
  ledgerRef: string | undefined,
  options: { minRole: MemberRole; preferCollaborative: boolean }
): { ledger: LedgerDto; allLedgers: LedgerDto[] } {
  const allLedgers = listUserLedgers(db, userId);
  if (allLedgers.length === 0) {
    throw notFound('当前账号下没有可用账本', 'NO_LEDGER');
  }

  let matched: LedgerDto | undefined;

  if (ledgerRef && ledgerRef.trim()) {
    const ref = ledgerRef.trim();
    const refLower = ref.toLowerCase();

    matched =
      allLedgers.find((l) => l.id === ref) ??
      allLedgers.find((l) => l.name === ref) ??
      allLedgers.find((l) => l.name.toLowerCase() === refLower);

    if (!matched) {
      const partialMatches = allLedgers.filter((l) => l.name.toLowerCase().includes(refLower));
      if (partialMatches.length === 1) {
        matched = partialMatches[0];
      }
    }

    if (!matched) {
      const existsInDb = db.prepare('SELECT id FROM ledgers WHERE id = ?').get(ref) as { id: string } | undefined;
      if (existsInDb) {
        throw forbidden('您不是该账本的成员，无权访问');
      }
      const availableNames = allLedgers.map((l) => l.name).join('、');
      throw badRequest(`未找到账本「${ref}」，可用账本: ${availableNames}`, 'LEDGER_NOT_FOUND');
    }
  } else if (options.preferCollaborative) {
    const collaborative = [...allLedgers]
      .reverse()
      .find((l) => l.type !== 'personal' || (l.memberCount ?? 0) > 1);
    matched = collaborative ?? allLedgers[0];
  } else {
    matched = allLedgers[0];
  }

  const role = matched.myRole ?? 'viewer';
  if (ROLE_RANK[role] < ROLE_RANK[options.minRole]) {
    throw forbidden(`您在账本「${matched.name}」的权限为 ${role}，需要 ${options.minRole} 及以上权限`);
  }

  return { ledger: matched, allLedgers };
}

function resolveMember(
  rawInput: string,
  members: LedgerMemberDto[],
  myMemberId: string | undefined
): LedgerMemberDto {
  const trimmed = rawInput.trim();
  const lower = trimmed.toLowerCase();

  if (SELF_ALIASES.has(lower) || SELF_ALIASES.has(trimmed)) {
    const selfMember = members.find((m) => m.id === myMemberId);
    if (selfMember) return selfMember;
  }

  const found =
    members.find((m) => m.id === trimmed) ??
    members.find((m) => m.displayName === trimmed) ??
    members.find((m) => m.displayName.toLowerCase() === lower) ??
    members.find((m) => m.username && m.username.toLowerCase() === lower);

  if (!found) {
    const available = members.map((m) => m.displayName).join('、');
    throw badRequest(`未找到成员「${trimmed}」，当前账本可用成员: ${available}`, 'MEMBER_NOT_FOUND');
  }
  return found;
}

function formatAABalancesAndDebts(
  db: DatabaseSync,
  ledgerId: string,
  members: LedgerMemberDto[]
): {
  aaBalances: Array<{ member: string; memberId: string; netYuan: string; status: 'receivable' | 'payable' | 'settled' }>;
  simplifiedDebts: Array<{ from: string; to: string; amountYuan: string }>;
} {
  const summary = computeLedgerAASummary(db, ledgerId);
  const memberNameMap = new Map(members.map((m) => [m.id, m.displayName]));

  const aaBalances = summary.members.map((b) => ({
    member: memberNameMap.get(b.memberId) ?? b.displayName ?? b.memberId,
    memberId: b.memberId,
    netYuan: centsToDecimalString(b.netBalanceCents),
    status: (b.netBalanceCents > 0 ? 'receivable' : b.netBalanceCents < 0 ? 'payable' : 'settled') as
      | 'receivable'
      | 'payable'
      | 'settled',
  }));

  const simplifiedDebts = summary.simplifiedDebts.map((e) => ({
    from: memberNameMap.get(e.fromMemberId) ?? e.fromMemberId,
    to: memberNameMap.get(e.toMemberId) ?? e.toMemberId,
    amountYuan: centsToDecimalString(e.amountCents),
  }));

  return { aaBalances, simplifiedDebts };
}

export function registerAiRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  sseHub: SSEHub,
  guards: { requireAuth: (req: any, reply: any) => Promise<void> }
): void {
  const sendDocs = async (req: FastifyRequest, reply: any) => {
    const origin = getRequestOrigin(req);
    reply.header('Content-Type', 'text/markdown; charset=utf-8');
    return reply.send(buildAiDocsMarkdown(origin));
  };

  // Public AI docs endpoints
  app.get('/llms.txt', sendDocs);
  app.get('/api/ai/docs', sendDocs);

  // GET /api/ai/context
  app.get('/api/ai/context', { preHandler: [guards.requireAuth] }, async (req) => {
    const user = req.authUser!;
    const query = req.query as { ledger?: string };

    const { ledger, allLedgers } = resolveUserLedgerForAi(db, user.id, query.ledger, {
      minRole: 'viewer',
      preferCollaborative: true,
    });

    const members = listLedgerMembers(db, ledger.id);
    const catRows = db
      .prepare('SELECT name, type FROM categories WHERE ledger_id = ? ORDER BY sort_order ASC, created_at ASC')
      .all(ledger.id) as Array<{ name: string; type: 'expense' | 'income' }>;

    const accountRows = db
      .prepare('SELECT name FROM accounts WHERE ledger_id = ? AND is_archived = 0 ORDER BY sort_order ASC, created_at ASC')
      .all(ledger.id) as Array<{ name: string }>;

    const tagRows = db
      .prepare('SELECT name FROM tags WHERE ledger_id = ? ORDER BY created_at ASC')
      .all(ledger.id) as Array<{ name: string }>;

    const { aaBalances, simplifiedDebts } = formatAABalancesAndDebts(db, ledger.id, members);

    return {
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
      },
      ledgers: allLedgers.map((l) => ({
        id: l.id,
        name: l.name,
        type: l.type,
        myRole: l.myRole,
        memberCount: l.memberCount ?? 1,
      })),
      activeLedger: {
        id: ledger.id,
        name: ledger.name,
        type: ledger.type,
        currency: ledger.currency,
        members: members.map((m) => ({
          id: m.id,
          name: m.displayName,
          isVirtual: m.isVirtual,
          isMe: m.userId === user.id,
          role: m.role,
        })),
        categories: {
          expense: catRows.filter((c) => c.type === 'expense').map((c) => c.name),
          income: catRows.filter((c) => c.type === 'income').map((c) => c.name),
        },
        accounts: accountRows.map((a) => a.name),
        tags: tagRows.map((t) => t.name),
      },
      aaBalances,
      simplifiedDebts,
    };
  });

  // POST /api/ai/record
  app.post('/api/ai/record', { preHandler: [guards.requireAuth] }, async (req, reply) => {
    const parsed = aiRecordSchema.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest(parsed.error.issues[0]?.message ?? '记账参数有误', 'VALIDATION_ERROR', parsed.error.issues);
    }

    const user = req.authUser!;
    const data = parsed.data;
    const splitInput = data.aa ?? data.split;
    const amountCents = parsePositiveYuan(data.amount, 'amount');

    const { ledger } = resolveUserLedgerForAi(db, user.id, data.ledger, {
      minRole: 'editor',
      preferCollaborative: Boolean(splitInput),
    });

    const members = listLedgerMembers(db, ledger.id);
    const myMember = members.find((m) => m.id === ledger.myMemberId) ?? members.find((m) => m.userId === user.id);
    const memberNameMap = new Map(members.map((m) => [m.id, m.displayName]));

    // Resolve category (optional)
    const categories = db
      .prepare('SELECT id, name, type FROM categories WHERE ledger_id = ? ORDER BY sort_order ASC, created_at ASC')
      .all(ledger.id) as Array<{ id: string; name: string; type: 'expense' | 'income' }>;

    let categoryId: string | null = null;
    let categoryName: string | null = null;
    if (data.category) {
      const catRef = data.category.trim();
      const catLower = catRef.toLowerCase();
      const preferredKind: 'expense' | 'income' =
        data.type === 'income' || data.type === 'refund' ? 'income' : 'expense';
      const foundCat =
        categories.find((c) => c.id === catRef) ??
        categories.find((c) => c.name === catRef && c.type === preferredKind) ??
        categories.find((c) => c.name === catRef) ??
        categories.find((c) => c.name.toLowerCase() === catLower && c.type === preferredKind) ??
        categories.find((c) => c.name.toLowerCase() === catLower);

      if (!foundCat) {
        const available = categories.filter((c) => c.type === preferredKind).map((c) => c.name).join('、');
        throw badRequest(`未找到分类「${catRef}」，可用分类: ${available}`, 'CATEGORY_NOT_FOUND');
      }
      categoryId = foundCat.id;
      categoryName = foundCat.name;
    }

    // Resolve accounts
    const accounts = db
      .prepare('SELECT id, name, is_archived FROM accounts WHERE ledger_id = ? ORDER BY sort_order ASC, created_at ASC')
      .all(ledger.id) as Array<{ id: string; name: string; is_archived: number }>;

    const resolveAccount = (raw: string, field: string): { id: string; name: string } => {
      const ref = raw.trim();
      const lower = ref.toLowerCase();
      const found =
        accounts.find((a) => a.id === ref) ??
        accounts.find((a) => a.name === ref) ??
        accounts.find((a) => a.name.toLowerCase() === lower);
      if (!found) {
        const available = accounts.filter((a) => !a.is_archived).map((a) => a.name).join('、');
        throw badRequest(`未找到账户「${ref}」(${field})，可用账户: ${available}`, 'ACCOUNT_NOT_FOUND');
      }
      return { id: found.id, name: found.name };
    };

    let accountId: string | null = null;
    let accountName: string | null = null;
    let toAccountId: string | null = null;

    if (data.account) {
      const acc = resolveAccount(data.account, 'account');
      accountId = acc.id;
      accountName = acc.name;
    } else {
      const defaultAcc = accounts.find((a) => !a.is_archived) ?? accounts[0];
      if (defaultAcc) {
        accountId = defaultAcc.id;
        accountName = defaultAcc.name;
      }
    }

    if (data.toAccount) {
      toAccountId = resolveAccount(data.toAccount, 'toAccount').id;
    }

    // Resolve or create tags cleanly (user already verified editor+)
    const tagIds: string[] = [];
    const createdTags: Array<{ id: string; ledgerId: string; name: string; color: string; createdAt: string }> = [];
    if (data.tags && data.tags.length > 0) {
      const existingTags = db
        .prepare('SELECT id, name FROM tags WHERE ledger_id = ?')
        .all(ledger.id) as Array<{ id: string; name: string }>;

      withTransaction(db, () => {
        for (const rawTag of data.tags!) {
          const trimmed = rawTag.trim();
          if (!trimmed) continue;
          const existing =
            existingTags.find((t) => t.id === trimmed) ??
            existingTags.find((t) => t.name.toLowerCase() === trimmed.toLowerCase());
          if (existing) {
            if (!tagIds.includes(existing.id)) tagIds.push(existing.id);
          } else {
            const newTagId = newId();
            const ts = nowIso();
            db.prepare('INSERT INTO tags (id, ledger_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)').run(
              newTagId,
              ledger.id,
              trimmed,
              '#52525B',
              ts
            );
            existingTags.push({ id: newTagId, name: trimmed });
            tagIds.push(newTagId);
            createdTags.push({ id: newTagId, ledgerId: ledger.id, name: trimmed, color: '#52525B', createdAt: ts });
          }
        }
      });

      for (const tag of createdTags) {
        sseHub.broadcast(ledger.id, 'tag.changed', { action: 'created', tag }, user.id);
      }
    }

    // Build AA split payload if provided
    let isSplit = false;
    let splitMode: SplitMode | null = null;
    let payers: SplitPayer[] | undefined;
    let participants: SplitParticipantPayload[] | undefined;

    if (splitInput) {
      isSplit = true;
      splitMode = splitInput.mode;

      if (splitInput.payers && splitInput.payers.length > 0) {
        payers = splitInput.payers.map((p) => {
          const m = resolveMember(p.name, members, myMember?.id);
          return {
            memberId: m.id,
            amountCents: parseNonNegativeYuan(p.amount, `payers[${p.name}].amount`),
          };
        });
      } else {
        const singlePayer = resolveMember(splitInput.payer ?? '我', members, myMember?.id);
        payers = [{ memberId: singlePayer.id, amountCents }];
      }

      if (!splitInput.participants || splitInput.participants.length === 0) {
        if (splitMode !== 'equal') {
          throw badRequest(`分账模式为 ${splitMode} 时必须提供 participants 明细`, 'MISSING_PARTICIPANTS');
        }
        participants = members.map((m) => ({ memberId: m.id }));
      } else {
        participants = splitInput.participants.map((entry) => {
          if (typeof entry === 'string') {
            const m = resolveMember(entry, members, myMember?.id);
            return { memberId: m.id };
          }
          const m = resolveMember(entry.name, members, myMember?.id);
          let basisPoints = entry.basisPoints;
          if (basisPoints === undefined && entry.percent !== undefined) {
            try {
              basisPoints = parsePercentToBasisPoints(entry.percent);
            } catch (err) {
              if (err instanceof BookIsleMathError) {
                throw badRequest(`成员「${entry.name}」比例格式无效: ${err.message}`, err.code);
              }
              throw err;
            }
          }
          let exactCents = entry.exactCents;
          if (exactCents === undefined && entry.amount !== undefined) {
            exactCents = parseNonNegativeYuan(entry.amount, `participants[${entry.name}].amount`);
          }
          return {
            memberId: m.id,
            basisPoints,
            shares: entry.shares,
            exactCents,
          };
        });
      }
    }

    const tx = createTransaction(
      db,
      ledger.id,
      ledger.currency,
      {
        userId: user.id,
        memberId: myMember?.id ?? null,
        displayName: myMember?.displayName ?? user.displayName,
      },
      {
        type: data.type as TransactionType,
        amountCents,
        occurredAt: data.date,
        note: data.note ?? '',
        categoryId,
        accountId,
        fromAccountId: data.type === 'transfer' ? accountId : null,
        toAccountId,
        reimbursementStatus: data.reimbursementStatus as ReimbursementStatus | undefined,
        tagIds,
        isSplit,
        splitMode,
        payers,
        participants,
      }
    );

    sseHub.broadcast(ledger.id, 'transaction.created', { transaction: tx }, user.id);

    const { simplifiedDebts } = formatAABalancesAndDebts(db, ledger.id, members);

    const splitSummary =
      tx.isSplit && tx.splitResult
        ? {
            mode: tx.splitResult.mode,
            direction: tx.splitResult.direction,
            remainderYuan: centsToDecimalString(tx.splitResult.remainderCents),
            remainderRecipients: tx.splitResult.remainderRecipients.map((id) => memberNameMap.get(id) ?? id),
            payers: tx.splitResult.payers.map((p) => ({
              member: memberNameMap.get(p.memberId) ?? p.memberId,
              amountYuan: centsToDecimalString(p.amountCents),
            })),
            participants: tx.splitResult.participants.map((p) => ({
              member: memberNameMap.get(p.memberId) ?? p.memberId,
              shareYuan: centsToDecimalString(p.amountCents),
              remainderYuan: centsToDecimalString(p.remainderCents),
            })),
            deltas: tx.splitResult.deltas.map((d) => ({
              member: memberNameMap.get(d.memberId) ?? d.memberId,
              deltaYuan: centsToDecimalString(d.deltaCents),
            })),
          }
        : null;

    return reply.status(201).send({
      ok: true,
      ledger: { id: ledger.id, name: ledger.name },
      transaction: {
        id: tx.id,
        type: tx.type,
        amountYuan: centsToDecimalString(tx.amountCents),
        category: tx.categoryName ?? categoryName,
        account: accountName,
        date: tx.occurredAt.slice(0, 10),
        note: tx.note ?? '',
        isSplit: tx.isSplit,
      },
      splitSummary,
      simplifiedDebts,
    });
  });

  // GET /api/ai/summary
  app.get('/api/ai/summary', { preHandler: [guards.requireAuth] }, async (req) => {
    const user = req.authUser!;
    const query = req.query as {
      ledger?: string;
      month?: string;
      year?: string;
      q?: string;
      limit?: string;
    };

    const { ledger } = resolveUserLedgerForAi(db, user.id, query.ledger, {
      minRole: 'viewer',
      preferCollaborative: true,
    });

    const conditions: string[] = ['t.ledger_id = ?'];
    const params: Array<string | number> = [ledger.id];
    let period = 'all';

    if (query.month && query.month.trim()) {
      const bounds = monthBounds(query.month.trim());
      conditions.push('t.occurred_at >= ?', 't.occurred_at <= ?');
      params.push(bounds.startIso, bounds.endIso);
      period = bounds.month;
    } else if (query.year && query.year.trim()) {
      const yearStr = query.year.trim();
      if (!/^\d{4}$/.test(yearStr)) {
        throw badRequest('year 参数必须为 YYYY 格式', 'INVALID_YEAR');
      }
      conditions.push('t.occurred_at >= ?', 't.occurred_at <= ?');
      params.push(`${yearStr}-01-01T00:00:00.000Z`, `${yearStr}-12-31T23:59:59.999Z`);
      period = yearStr;
    }

    if (query.q && query.q.trim()) {
      const pattern = `%${query.q.trim()}%`;
      conditions.push("(t.note LIKE ? OR COALESCE(c.name, '') LIKE ?)");
      params.push(pattern, pattern);
    }

    const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit ?? '20', 10) || 20));

    const allRows = db
      .prepare(
        `SELECT t.*, c.name AS category_name
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY t.occurred_at DESC, t.created_at DESC`
      )
      .all(...params) as any[];

    let totalIncome = 0n;
    let totalExpense = 0n;
    const catTotals = new Map<string, { category: string; total: bigint; count: number }>();

    for (const r of allRows) {
      const amt = BigInt(r.amount_cents);
      const type = r.type as TransactionType;
      if (type === 'income' || type === 'refund') {
        totalIncome += amt;
      } else if (type === 'expense' || type === 'reimbursement') {
        totalExpense += amt;
      }

      if (type !== 'transfer') {
        const catLabel = r.category_name ?? '未分类';
        const entry = catTotals.get(catLabel) ?? { category: catLabel, total: 0n, count: 0 };
        entry.total += amt;
        entry.count += 1;
        catTotals.set(catLabel, entry);
      }
    }

    const byCategory = Array.from(catTotals.values())
      .sort((a, b) => (a.total === b.total ? 0 : a.total > b.total ? -1 : 1))
      .map((c) => ({
        category: c.category,
        amountYuan: centsToDecimalString(Number(c.total)),
        count: c.count,
      }));

    const slicedTxs = hydrateTransactionRows(db, ledger.id, allRows.slice(0, limit));
    const members = listLedgerMembers(db, ledger.id);
    const { aaBalances, simplifiedDebts } = formatAABalancesAndDebts(db, ledger.id, members);

    return {
      ledger: { id: ledger.id, name: ledger.name },
      period,
      totals: {
        incomeYuan: centsToDecimalString(Number(totalIncome)),
        expenseYuan: centsToDecimalString(Number(totalExpense)),
        netYuan: centsToDecimalString(Number(totalIncome - totalExpense)),
        count: allRows.length,
      },
      byCategory,
      aaBalances,
      simplifiedDebts,
      transactions: slicedTxs.map((tx) => ({
        id: tx.id,
        date: tx.occurredAt.slice(0, 10),
        type: tx.type,
        amountYuan: centsToDecimalString(tx.amountCents),
        category: tx.categoryName ?? null,
        note: tx.note ?? '',
        isSplit: tx.isSplit,
      })),
    };
  });

  // POST /api/ai/settle
  app.post('/api/ai/settle', { preHandler: [guards.requireAuth] }, async (req, reply) => {
    const parsed = aiSettleSchema.safeParse(req.body);
    if (!parsed.success) {
      throw badRequest(parsed.error.issues[0]?.message ?? '结算参数有误', 'VALIDATION_ERROR', parsed.error.issues);
    }

    const user = req.authUser!;
    const data = parsed.data;

    const { ledger } = resolveUserLedgerForAi(db, user.id, data.ledger, {
      minRole: 'editor',
      preferCollaborative: true,
    });

    const members = listLedgerMembers(db, ledger.id);
    const myMember = members.find((m) => m.id === ledger.myMemberId) ?? members.find((m) => m.userId === user.id);
    const memberNameMap = new Map(members.map((m) => [m.id, m.displayName]));

    const fromMember = resolveMember(data.from, members, myMember?.id);
    const toMember = resolveMember(data.to, members, myMember?.id);

    if (fromMember.id === toMember.id) {
      throw badRequest('付款成员与收款成员不能为同一人', 'SELF_SETTLEMENT');
    }

    let amountCents: number;
    if (data.amount !== undefined) {
      amountCents = parsePositiveYuan(data.amount, 'amount');
    } else {
      const currentSummary = computeLedgerAASummary(db, ledger.id);
      const matchingEdge = currentSummary.simplifiedDebts.find(
        (e) => e.fromMemberId === fromMember.id && e.toMemberId === toMember.id
      );
      if (!matchingEdge) {
        const currentDebtsDesc =
          currentSummary.simplifiedDebts.length > 0
            ? currentSummary.simplifiedDebts
                .map(
                  (e) =>
                    `${memberNameMap.get(e.fromMemberId) ?? e.fromMemberId} -> ${memberNameMap.get(e.toMemberId) ?? e.toMemberId} ¥${centsToDecimalString(e.amountCents)}`
                )
                .join('; ')
            : '当前已全部结清';
        throw badRequest(
          `未找到 ${fromMember.displayName} 向 ${toMember.displayName} 的待结算欠款 (${currentDebtsDesc})`,
          'NO_MATCHING_DEBT'
        );
      }
      amountCents = matchingEdge.amountCents;
    }

    const settlementId = newId();
    const settledAt = normalizeOccurredAt(data.date);
    const note = (data.note ?? '').trim();
    const ts = nowIso();

    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO settlements (
          id, ledger_id, from_member_id, to_member_id, amount_cents, settled_at, note, created_by_user_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(settlementId, ledger.id, fromMember.id, toMember.id, amountCents, settledAt, note, user.id, ts);

      recordAuditLog(db, {
        ledgerId: ledger.id,
        actorUserId: user.id,
        actorMemberId: myMember?.id ?? null,
        actorName: myMember?.displayName ?? user.displayName,
        action: 'settlement.create',
        entityType: 'settlement',
        entityId: settlementId,
        summary: `${fromMember.displayName} 向 ${toMember.displayName} 结算 ${formatCents(amountCents)}`,
        detail: {
          fromMemberId: fromMember.id,
          toMemberId: toMember.id,
          amountCents,
          note,
          via: 'ai_api',
        },
      });
    });

    const settlementObj: Settlement = {
      id: settlementId,
      ledgerId: ledger.id,
      fromMemberId: fromMember.id,
      toMemberId: toMember.id,
      amountCents,
      settledAt,
      note,
      createdBy: user.id,
      createdAt: ts,
    };

    sseHub.broadcast(ledger.id, 'settlement.created', { settlement: settlementObj }, user.id);

    const { simplifiedDebts: remainingDebts } = formatAABalancesAndDebts(db, ledger.id, members);

    return reply.status(201).send({
      ok: true,
      ledger: { id: ledger.id, name: ledger.name },
      settlement: {
        id: settlementId,
        from: fromMember.displayName,
        to: toMember.displayName,
        amountYuan: centsToDecimalString(amountCents),
        settledAt: settledAt.slice(0, 10),
        note,
      },
      remainingDebts,
    });
  });
}
