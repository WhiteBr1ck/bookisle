import type {
  AASummaryResponse,
  Account as CoreAccount,
  AccountType,
  Attachment as CoreAttachment,
  AuditLog as CoreAuditLog,
  BatchEditPayload,
  Category as CoreCategory,
  CategoryType,
  DebtEdge,
  Ledger as CoreLedger,
  LedgerInvite,
  LedgerMember as CoreLedgerMember,
  LedgerType,
  MemberBalance,
  MemberRole,
  MemberTraceItem,
  MemberTraceResult,
  QuickTemplate as CoreQuickTemplate,
  RecurringFrequency,
  RecurringRule as CoreRecurringRule,
  ReimbursementStatus,
  Settlement as CoreSettlement,
  SplitDirection,
  SplitMode,
  SplitParticipantInput,
  SplitPayer,
  SplitResult,
  Tag as CoreTag,
  Transaction as CoreTransaction,
  TransactionType,
  User,
} from '@bookisle/core';

export type {
  AASummaryResponse,
  AccountType,
  BatchEditPayload,
  CategoryType,
  DebtEdge,
  LedgerInvite,
  LedgerType,
  MemberBalance,
  MemberRole,
  MemberTraceItem,
  MemberTraceResult,
  RecurringFrequency,
  ReimbursementStatus,
  SplitDirection,
  SplitMode,
  SplitParticipantInput,
  SplitPayer,
  SplitResult,
  TransactionType,
};

export type AuthUser = User & {
  isAdmin?: boolean;
};
export type Ledger = CoreLedger & {
  myMemberId?: string;
  transactionCount?: number;
};
export type LedgerMember = CoreLedgerMember;
export type Account = CoreAccount;
export type Category = CoreCategory;
export type Tag = CoreTag;
export type AttachmentDTO = CoreAttachment;
export type SettlementDTO = CoreSettlement;
export type RecurringRuleDTO = CoreRecurringRule;
export type QuickTemplateDTO = CoreQuickTemplate;
export type AuditLogDTO = CoreAuditLog;
export type AASummaryDTO = AASummaryResponse;

export interface TransactionDTO extends CoreTransaction {
  fromAccountId?: string | null;
  tags?: Tag[];
  attachments?: AttachmentDTO[];
}

export interface MemberTraceResponseDTO extends MemberTraceResult {
  member?: LedgerMember;
}

export interface LedgerSummaryDTO {
  startDate?: string | null;
  endDate?: string | null;
  totalIncomeCents: number;
  pureIncomeCents?: number;
  totalRefundCents?: number;
  totalExpenseCents: number;
  totalTransferCents?: number;
  netCents: number;
  transactionCount?: number;
  byCategory: Array<{
    categoryId: string | null;
    categoryName: string;
    type: 'expense' | 'income';
    totalCents: number;
    count: number;
    basisPoints?: number;
  }>;
  byAccount?: Array<{
    accountId: string;
    name: string;
    type: AccountType;
    initialBalanceCents: number;
    currentBalanceCents: number;
  }>;
  pendingReimbursements?: {
    count: number;
    totalCents: number;
    transactions: TransactionDTO[];
  };
}

export interface CalendarDayDTO {
  date: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  count: number;
  transactions: TransactionDTO[];
}

export interface CalendarResponseDTO {
  month: string;
  totalIncomeCents: number;
  totalExpenseCents: number;
  netCents: number;
  days: CalendarDayDTO[];
}

export interface CalendarYearMonthDTO {
  month: string;
  monthIndex: number;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  count: number;
}

export interface CalendarYearResponseDTO {
  year: string;
  totalIncomeCents: number;
  totalExpenseCents: number;
  totalNetCents: number;
  totalCount: number;
  months: CalendarYearMonthDTO[];
}

export interface ApiKeyDTO {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}
