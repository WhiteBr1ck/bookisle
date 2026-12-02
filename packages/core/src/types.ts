import type { Cents } from './money.js';

// ============================================================================
// Core Domain Enums / Union Types
// ============================================================================

export type LedgerType = 'personal' | 'family' | 'couple' | 'travel' | 'team' | 'custom';

export type MemberRole = 'owner' | 'admin' | 'editor' | 'viewer';

export type TransactionType = 'expense' | 'income' | 'transfer' | 'refund' | 'reimbursement';

export type ReimbursementStatus = 'none' | 'pending' | 'reimbursed';

export type SplitMode = 'equal' | 'percentage' | 'shares' | 'exact';

export type SplitDirection = 'expense' | 'income';

export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type CategoryType = 'expense' | 'income';

export type AccountType = 'cash' | 'bank' | 'alipay' | 'wechat' | 'credit' | 'investment' | 'other';

// ============================================================================
// User, Ledger, Member & Collaboration Entities
// ============================================================================

export interface User {
  id: string;
  username: string;
  email?: string | null;
  displayName: string;
  avatarColor?: string | null;
  createdAt: string;
}

export interface Ledger {
  id: string;
  name: string;
  type: LedgerType;
  description?: string | null;
  currency: string;
  icon?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  myRole?: MemberRole;
  memberCount?: number;
}

/**
 * Supports both registered users (`userId != null`, `isVirtual = false`)
 * and virtual/offline companions (`userId = null`, `isVirtual = true`)
 * who can participate in AA splits immediately and optionally link later via invite.
 */
export interface LedgerMember {
  id: string;
  ledgerId: string;
  userId: string | null;
  displayName: string;
  role: MemberRole;
  isVirtual: boolean;
  avatarColor?: string | null;
  joinedAt: string;
}

export interface LedgerInvite {
  id: string;
  ledgerId: string;
  code: string;
  role: MemberRole;
  targetVirtualMemberId?: string | null;
  maxUses?: number | null;
  usedCount: number;
  expiresAt?: string | null;
  createdBy: string;
  createdAt: string;
}

// ============================================================================
// Bookkeeping Metadata Entities
// ============================================================================

export interface Account {
  id: string;
  ledgerId: string;
  name: string;
  type: AccountType;
  initialBalanceCents: Cents;
  currentBalanceCents?: Cents;
  icon?: string | null;
  color?: string | null;
  isArchived?: boolean;
  sortOrder?: number;
  createdAt: string;
}

export interface Category {
  id: string;
  ledgerId: string;
  name: string;
  type: CategoryType;
  icon?: string | null;
  color?: string | null;
  parentId?: string | null;
  sortOrder?: number;
  isSystem?: boolean;
  createdAt: string;
}

export interface Tag {
  id: string;
  ledgerId: string;
  name: string;
  color?: string | null;
  createdAt: string;
}

export interface Attachment {
  id: string;
  ledgerId: string;
  transactionId?: string | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdBy: string;
  createdAt: string;
  url?: string;
}

// ============================================================================
// AA Split Engine Types
// ============================================================================

export interface SplitPayer {
  memberId: string;
  /** Non-negative integer cents paid (expense) or received (income). */
  amountCents: Cents;
}

export interface SplitParticipantInput {
  memberId: string;
  /** Used when `mode === 'percentage'`. Integer basis points `0..10000`, must sum to `10000`. */
  basisPoints?: number;
  /** Used when `mode === 'shares'`. Non-negative integer share weight, total must be `> 0`. */
  shares?: number;
  /** Used when `mode === 'exact'`. Non-negative integer cents, must sum to `totalCents`. */
  exactCents?: Cents;
}

export interface SplitInput {
  /** `'expense'` = payers paid, participants owe; `'income'` = receivers received, participants entitled. */
  direction: SplitDirection;
  /** Strictly positive total bill amount in integer cents. */
  totalCents: Cents;
  mode: SplitMode;
  payers: readonly SplitPayer[];
  participants: readonly SplitParticipantInput[];
}

export interface SplitParticipant {
  memberId: string;
  /** Final exact integer cents allocated to this participant (`baseCents + remainderCents`). */
  amountCents: Cents;
  /** Floor integer cents before Largest Remainder distribution. */
  baseCents: Cents;
  /** Extra remainder cent allocated by Largest Remainder Method (`0` or `1`). */
  remainderCents: Cents;
  /** Basis points used when `mode === 'percentage'`. */
  basisPoints?: number;
  /** Share weight used when `mode === 'shares'`. */
  shares?: number;
}

export interface SplitMemberDelta {
  memberId: string;
  /** Amount paid (expense) or received (income) by this member. */
  paidCents: Cents;
  /** Amount owed (expense) or entitled (income) by this member. */
  shareCents: Cents;
  /**
   * Net balance change for this member:
   * - `expense`: `paidCents - shareCents` (`> 0` receivable, `< 0` payable)
   * - `income`:  `shareCents - paidCents` (`> 0` receivable, `< 0` payable)
   */
  deltaCents: Cents;
}

export interface SplitResult {
  direction: SplitDirection;
  mode: SplitMode;
  totalCents: Cents;
  payers: SplitPayer[];
  participants: SplitParticipant[];
  deltas: SplitMemberDelta[];
  /** Total remainder cents distributed via Largest Remainder Method (0 for exact/divisible splits). */
  remainderCents: Cents;
  /**
   * Ordered list of memberIds who each received +1 remainder cent,
   * deterministically sorted by (largest exact remainder DESC, memberId ASC).
   */
  remainderRecipients: string[];
  /** Runtime-asserted sum of all member deltas; always strictly `0`. */
  zeroSumCheck: Cents;
}

export interface ProportionalRefundSplitInput {
  originalSplit: SplitResult;
  refundCents: Cents;
  /**
   * Members who actually received the refund cash (sum must equal `refundCents`).
   * If omitted, defaults to proportional allocation across `originalSplit.payers`.
   */
  receivers?: readonly SplitPayer[];
  /** If `false` (default), rejects `refundCents > originalSplit.totalCents`. */
  allowExceedOriginal?: boolean;
}

// ============================================================================
// Transaction, Settlement, Balance, Debt & Trace Types
// ============================================================================

/**
 * Minimal structural projection of a Transaction needed by balance, pairwise debt,
 * and member trace computations. Full `Transaction` objects satisfy this directly.
 */
export interface SplitTransactionLike {
  id: string;
  type: TransactionType;
  amountCents: Cents;
  occurredAt: string;
  note?: string | null;
  categoryName?: string | null;
  isSplit: boolean;
  splitMode?: SplitMode | null;
  splitResult?: SplitResult | null;
}

export interface Transaction extends SplitTransactionLike {
  ledgerId: string;
  currency: string;
  categoryId: string | null;
  accountId: string | null;
  toAccountId?: string | null;
  relatedTransactionId?: string | null;
  reimbursementStatus: ReimbursementStatus;
  tagIds?: string[];
  attachmentIds?: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Minimal structural projection of a Settlement needed by balance, pairwise debt,
 * and member trace computations. Full `Settlement` objects satisfy this directly.
 */
export interface SettlementLike {
  id: string;
  fromMemberId: string;
  toMemberId: string;
  amountCents: Cents;
  settledAt: string;
  note?: string | null;
}

export interface Settlement extends SettlementLike {
  ledgerId: string;
  createdBy: string;
  createdAt: string;
}

export interface MemberBalance {
  memberId: string;
  displayName?: string;
  /** Total paid across AA expense splits. */
  totalPaidCents: Cents;
  /** Total owed across AA expense splits. */
  totalShareCents: Cents;
  /** Total cash received across AA income / refund splits. */
  totalIncomeReceivedCents: Cents;
  /** Total entitlement across AA income / refund splits. */
  totalIncomeEntitledCents: Cents;
  /** Total settlement cash sent (`fromMemberId === memberId`). */
  totalSettlementPaidCents: Cents;
  /** Total settlement cash received (`toMemberId === memberId`). */
  totalSettlementReceivedCents: Cents;
  /**
   * Exact net balance:
   * `(totalPaidCents - totalShareCents) + (totalIncomeEntitledCents - totalIncomeReceivedCents) + (totalSettlementPaidCents - totalSettlementReceivedCents)`
   * `> 0`: receivable (应收), `< 0`: payable (应付), `0`: settled (已结清).
   */
  netBalanceCents: Cents;
}

export interface LedgerBalanceSummary {
  members: MemberBalance[];
  totalReceivableCents: Cents;
  totalPayableCents: Cents;
  /** Sum of all `netBalanceCents`; runtime-asserted to equal `0`. */
  zeroSumCheckCents: Cents;
  balanced: boolean;
}

export interface DebtEdge {
  /** Debtor memberId who pays. */
  fromMemberId: string;
  /** Creditor memberId who receives. */
  toMemberId: string;
  /** Strictly positive transfer amount in integer cents. */
  amountCents: Cents;
}

export type DebtSimplificationAlgorithm = 'empty' | 'exact_subset_dp' | 'greedy';

export interface SimplifyDebtsResult {
  edges: DebtEdge[];
  algorithm: DebtSimplificationAlgorithm;
  activeMemberCount: number;
  totalFlowCents: Cents;
  zeroSumGroupCount: number;
}

export type MemberTraceItemKind =
  | 'split_expense'
  | 'split_income'
  | 'settlement_paid'
  | 'settlement_received';

export interface MemberTraceItem {
  id: string;
  kind: MemberTraceItemKind;
  occurredAt: string;
  title: string;
  transactionType?: TransactionType;
  splitMode?: SplitMode | null;
  /** Full bill amount or settlement amount in integer cents. */
  totalAmountCents: Cents;
  /** Amount paid (expense), received (income), or transferred (settlement). */
  paidOrReceivedCents: Cents;
  /** Member's owed share (expense), entitled share (income), or 0 (settlement). */
  shareCents: Cents;
  /** Extra remainder cent received in this split (`0` or `1`). */
  remainderCents: Cents;
  /** Signed impact on this member's net balance. */
  deltaCents: Cents;
  /** Cumulative net balance immediately after this item. */
  runningBalanceCents: Cents;
  /** For settlement items: the counterparty memberId. */
  counterpartyMemberId?: string;
  note?: string | null;
}

export interface MemberTraceResult {
  memberId: string;
  items: MemberTraceItem[];
  /** Exact final running balance matching `computeLedgerBalances`. */
  finalBalanceCents: Cents;
}

export interface AASummaryResponse {
  balanced: boolean;
  totalBalanceCheck: Cents;
  members: MemberBalance[];
  simplifiedDebts: DebtEdge[];
  pairwiseDebts: DebtEdge[];
  stats: {
    splitTransactionCount: number;
    settlementCount: number;
    totalReceivableCents: Cents;
    totalPayableCents: Cents;
    simplifiedTransferCount: number;
    pairwiseTransferCount: number;
  };
}

// ============================================================================
// Recurring Rules, Templates, Audit Logs, SSE & Batch Edit DTOs
// ============================================================================

export interface RecurringRule {
  id: string;
  ledgerId: string;
  name: string;
  type: TransactionType;
  amountCents: Cents;
  categoryId: string | null;
  accountId: string | null;
  toAccountId?: string | null;
  frequency: RecurringFrequency;
  interval: number;
  dayOfMonth?: number | null;
  dayOfWeek?: number | null;
  nextRunDate: string;
  endDate?: string | null;
  isActive: boolean;
  note?: string | null;
  tagIds?: string[];
  isSplit?: boolean;
  splitConfigJson?: string | null;
  lastRunAt?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuickTemplate {
  id: string;
  ledgerId: string;
  name: string;
  type: TransactionType;
  amountCents: Cents | null;
  categoryId: string | null;
  accountId: string | null;
  toAccountId?: string | null;
  note?: string | null;
  tagIds?: string[];
  isSplit?: boolean;
  splitConfigJson?: string | null;
  sortOrder?: number;
  createdBy: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  ledgerId: string;
  actorUserId: string | null;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  detailJson?: string | null;
  createdAt: string;
}

export type SSEEventType =
  | 'connected'
  | 'heartbeat'
  | 'transaction.created'
  | 'transaction.updated'
  | 'transaction.deleted'
  | 'transaction.batch_updated'
  | 'settlement.created'
  | 'settlement.deleted'
  | 'member.added'
  | 'member.updated'
  | 'member.removed'
  | 'ledger.updated'
  | 'account.changed'
  | 'category.changed'
  | 'tag.changed'
  | 'recurring.changed'
  | 'template.changed';

export interface SSEEvent<T = unknown> {
  id: string;
  type: SSEEventType;
  ledgerId: string;
  actorUserId?: string | null;
  timestamp: string;
  payload: T;
}

export interface BatchEditPayload {
  transactionIds: string[];
  categoryId?: string | null;
  addTagIds?: string[];
  removeTagIds?: string[];
  occurredAt?: string;
  reimbursementStatus?: ReimbursementStatus;
  delete?: boolean;
}
