// Money & integer-cent utilities
export {
  BASIS_POINTS_TOTAL,
  BookIsleMathError,
  MAX_SAFE_CENTS,
  MIN_SAFE_CENTS,
  assertNonNegativeCents,
  assertPositiveCents,
  assertSafeCents,
  bigIntToSafeCents,
  centsToDecimalString,
  compareIds,
  formatBasisPoints,
  formatCents,
  parsePercentToBasisPoints,
  parseYuanToCents,
  safeAddCents,
  sumCents,
  type BookIsleMathErrorCode,
  type Cents,
  type FormatBasisPointsOptions,
  type FormatCentsOptions,
} from './money.js';

// Shared domain & API DTO types
export type {
  AASummaryResponse,
  Account,
  AccountType,
  Attachment,
  AuditLog,
  BatchEditPayload,
  Category,
  CategoryType,
  DebtEdge,
  DebtSimplificationAlgorithm,
  Ledger,
  LedgerBalanceSummary,
  LedgerInvite,
  LedgerMember,
  LedgerType,
  MemberBalance,
  MemberRole,
  MemberTraceItem,
  MemberTraceItemKind,
  MemberTraceResult,
  ProportionalRefundSplitInput,
  QuickTemplate,
  RecurringFrequency,
  RecurringRule,
  ReimbursementStatus,
  SSEEvent,
  SSEEventType,
  Settlement,
  SettlementLike,
  SimplifyDebtsResult,
  SplitDirection,
  SplitInput,
  SplitMemberDelta,
  SplitMode,
  SplitParticipant,
  SplitParticipantInput,
  SplitPayer,
  SplitResult,
  SplitTransactionLike,
  Tag,
  Transaction,
  TransactionType,
  User,
} from './types.js';

// AA Split & proportional refund engine
export {
  assertValidSplitResult,
  calculateProportionalRefundSplit,
  calculateSplit,
} from './split.js';

// Ledger balance, pairwise debts & member audit trace
export {
  computeLedgerBalances,
  computeMemberTrace,
  computePairwiseDebts,
} from './balance.js';

// Debt simplification engine
export {
  EXACT_SIMPLIFY_MAX_MEMBERS,
  simplifyDebts,
  simplifyDebtsDetailed,
  type MemberBalanceInput,
} from './debt.js';
