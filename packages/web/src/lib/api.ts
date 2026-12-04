import type {
  AASummaryDTO,
  Account,
  AccountType,
  ApiKeyDTO,
  AttachmentDTO,
  AuditLogDTO,
  AuthUser,
  BatchEditPayload,
  CalendarResponseDTO,
  CalendarYearResponseDTO,
  Category,
  Ledger,
  LedgerInvite,
  LedgerMember,
  LedgerSummaryDTO,
  LedgerType,
  MemberRole,
  MemberTraceResponseDTO,
  QuickTemplateDTO,
  RecurringFrequency,
  RecurringRuleDTO,
  ReimbursementStatus,
  SettlementDTO,
  SplitDirection,
  SplitMode,
  SplitParticipantInput,
  SplitPayer,
  Tag,
  TransactionDTO,
  TransactionType,
} from './types';

const TOKEN_KEY = 'bookisle_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function extractErrorInfo(data: unknown, status: number): { message: string; code?: string } {
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    if (record.error && typeof record.error === 'object') {
      const errObj = record.error as Record<string, unknown>;
      return {
        message: typeof errObj.message === 'string' ? errObj.message : `HTTP ${status}`,
        code: typeof errObj.code === 'string' ? errObj.code : undefined,
      };
    }
    if (typeof record.error === 'string') {
      return { message: record.error };
    }
    if (typeof record.message === 'string') {
      return { message: record.message };
    }
  }
  if (typeof data === 'string' && data.trim()) {
    return { message: data };
  }
  return { message: `HTTP ${status}` };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init?.headers);
  if (!headers.has('Content-Type') && init?.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const contentType = res.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : await res.text().catch(() => '');

  if (!res.ok) {
    const { message, code } = extractErrorInfo(data, res.status);
    throw new ApiError(message, res.status, code);
  }

  return data as T;
}

export interface TransactionQueryParams {
  q?: string;
  type?: TransactionType | '';
  categoryId?: string;
  tagId?: string;
  memberId?: string;
  accountId?: string;
  startDate?: string;
  endDate?: string;
  isSplit?: boolean;
  reimbursementStatus?: ReimbursementStatus | '';
  page?: number;
  pageSize?: number;
}

export interface TransactionUpsertPayload {
  type: TransactionType;
  amountCents: number;
  categoryId?: string | null;
  accountId?: string | null;
  fromAccountId?: string | null;
  toAccountId?: string | null;
  relatedTransactionId?: string | null;
  reimbursementStatus?: ReimbursementStatus;
  occurredAt: string;
  note?: string;
  tagIds?: string[];
  attachmentIds?: string[];
  isSplit?: boolean;
  splitMode?: SplitMode | null;
  splitDirection?: SplitDirection | null;
  payers?: SplitPayer[];
  participants?: SplitParticipantInput[];
  proportionalRefund?: boolean;
}

export const api = {
  // Auth
  async authConfig(): Promise<{ allowRegistration: boolean }> {
    try {
      const res = await request<{ allowRegistration?: boolean }>('/api/auth/config');
      return { allowRegistration: res.allowRegistration !== false };
    } catch {
      return { allowRegistration: true };
    }
  },

  async me(): Promise<AuthUser | null> {
    try {
      const res = await request<{ user: AuthUser }>('/api/auth/me');
      return res.user;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      throw err;
    }
  },

  async login(payload: { username: string; password: string }): Promise<AuthUser> {
    const res = await request<{ user: AuthUser; token?: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: payload.username, username: payload.username, password: payload.password }),
    });
    if (res.token) setStoredToken(res.token);
    return res.user;
  },

  async register(payload: {
    username: string;
    displayName: string;
    password: string;
  }): Promise<AuthUser> {
    const res = await request<{ user: AuthUser; token?: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.token) setStoredToken(res.token);
    return res.user;
  },

  async logout(): Promise<void> {
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } finally {
      setStoredToken(null);
    }
  },

  async updateProfile(payload: {
    username?: string;
    displayName?: string;
  }): Promise<AuthUser> {
    const res = await request<{ user: AuthUser }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return res.user;
  },

  async changePassword(payload: {
    currentPassword: string;
    newPassword: string;
  }): Promise<void> {
    await request('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Personal API Keys
  async listApiKeys(): Promise<ApiKeyDTO[]> {
    const res = await request<{ apiKeys: ApiKeyDTO[] }>('/api/auth/api-keys');
    return res.apiKeys ?? [];
  },

  async createApiKey(payload?: {
    name?: string;
  }): Promise<{ apiKey: ApiKeyDTO; secret: string }> {
    return request<{ apiKey: ApiKeyDTO; secret: string }>('/api/auth/api-keys', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  },

  async revokeApiKey(keyId: string): Promise<void> {
    await request(`/api/auth/api-keys/${encodeURIComponent(keyId)}`, { method: 'DELETE' });
  },

  // Ledgers
  async listLedgers(): Promise<Ledger[]> {
    const res = await request<{ ledgers: Ledger[] }>('/api/ledgers');
    return res.ledgers ?? [];
  },

  async createLedger(payload: { name: string; type: LedgerType; currency?: string }): Promise<Ledger> {
    const res = await request<{ ledger: Ledger }>('/api/ledgers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.ledger;
  },

  async createDemoLedger(): Promise<Ledger> {
    const res = await request<{ ledger: Ledger }>('/api/ledgers/demo', { method: 'POST' });
    return res.ledger;
  },

  async deleteLedger(ledgerId: string): Promise<void> {
    await request(`/api/ledgers/${ledgerId}`, { method: 'DELETE' });
  },

  // Members & Invites
  async listMembers(ledgerId: string): Promise<LedgerMember[]> {
    const res = await request<{ members: LedgerMember[] }>(`/api/ledgers/${ledgerId}/members`);
    return res.members ?? [];
  },

  async addVirtualMember(
    ledgerId: string,
    payload: { displayName: string; role?: MemberRole },
  ): Promise<LedgerMember> {
    const res = await request<{ member: LedgerMember }>(`/api/ledgers/${ledgerId}/members`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.member;
  },

  async updateMember(
    ledgerId: string,
    memberId: string,
    payload: { displayName?: string; role?: MemberRole },
  ): Promise<LedgerMember> {
    const res = await request<{ member: LedgerMember }>(
      `/api/ledgers/${ledgerId}/members/${memberId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
    return res.member;
  },

  async updateMemberRole(
    ledgerId: string,
    memberId: string,
    role: MemberRole,
  ): Promise<LedgerMember> {
    return this.updateMember(ledgerId, memberId, { role });
  },

  async deleteMember(ledgerId: string, memberId: string): Promise<void> {
    await request(`/api/ledgers/${ledgerId}/members/${memberId}`, { method: 'DELETE' });
  },

  async createInvite(
    ledgerId: string,
    payload: { role: MemberRole; targetVirtualMemberId?: string | null; maxUses?: number },
  ): Promise<LedgerInvite> {
    const res = await request<{ invite: LedgerInvite }>(`/api/ledgers/${ledgerId}/invites`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.invite;
  },

  async joinInvite(code: string): Promise<{ ledger: Ledger; member: LedgerMember }> {
    return request<{ ledger: Ledger; member: LedgerMember }>(
      `/api/invites/${encodeURIComponent(code.trim())}/join`,
      { method: 'POST' },
    );
  },

  async listAuditLogs(ledgerId: string, limit = 80): Promise<AuditLogDTO[]> {
    const res = await request<{ items: AuditLogDTO[]; total: number }>(
      `/api/ledgers/${ledgerId}/audit-logs?limit=${limit}`,
    );
    return res.items ?? [];
  },

  // Accounts, Categories, Tags
  async listAccounts(ledgerId: string): Promise<Account[]> {
    const res = await request<{ accounts: Account[] }>(`/api/ledgers/${ledgerId}/accounts`);
    return res.accounts ?? [];
  },

  async createAccount(
    ledgerId: string,
    payload: { name: string; type: AccountType; initialBalanceCents: number },
  ): Promise<Account> {
    const res = await request<{ account: Account }>(`/api/ledgers/${ledgerId}/accounts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.account;
  },

  async deleteAccount(ledgerId: string, accountId: string): Promise<void> {
    await request(`/api/ledgers/${ledgerId}/accounts/${accountId}`, { method: 'DELETE' });
  },

  async listCategories(ledgerId: string): Promise<Category[]> {
    const res = await request<{ categories: Category[] }>(`/api/ledgers/${ledgerId}/categories`);
    return res.categories ?? [];
  },

  async createCategory(
    ledgerId: string,
    payload: { name: string; type: 'expense' | 'income'; icon?: string },
  ): Promise<Category> {
    const res = await request<{ category: Category }>(`/api/ledgers/${ledgerId}/categories`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.category;
  },

  async reorderCategories(ledgerId: string, ids: string[]): Promise<void> {
    await request(`/api/ledgers/${ledgerId}/categories/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ ids }),
    });
  },

  async deleteCategory(ledgerId: string, categoryId: string): Promise<void> {
    await request(`/api/ledgers/${ledgerId}/categories/${categoryId}`, { method: 'DELETE' });
  },

  async listTags(ledgerId: string): Promise<Tag[]> {
    const res = await request<{ tags: Tag[] }>(`/api/ledgers/${ledgerId}/tags`);
    return res.tags ?? [];
  },

  async createTag(ledgerId: string, payload: { name: string }): Promise<Tag> {
    const res = await request<{ tag: Tag }>(`/api/ledgers/${ledgerId}/tags`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.tag;
  },

  async deleteTag(ledgerId: string, tagId: string): Promise<void> {
    await request(`/api/ledgers/${ledgerId}/tags/${tagId}`, { method: 'DELETE' });
  },

  // Transactions
  async listTransactions(
    ledgerId: string,
    params?: TransactionQueryParams,
  ): Promise<{ transactions: TransactionDTO[]; total: number }> {
    const qs = new URLSearchParams();
    if (params) {
      if (params.q) qs.set('q', params.q);
      if (params.type) qs.set('type', params.type);
      if (params.categoryId) qs.set('categoryId', params.categoryId);
      if (params.tagId) qs.set('tagId', params.tagId);
      if (params.memberId) qs.set('memberId', params.memberId);
      if (params.accountId) qs.set('accountId', params.accountId);
      if (params.startDate) qs.set('startDate', params.startDate);
      if (params.endDate) qs.set('endDate', params.endDate);
      if (params.isSplit) qs.set('isSplit', 'true');
      if (params.reimbursementStatus) qs.set('reimbursementStatus', params.reimbursementStatus);
      if (params.page) qs.set('page', String(params.page));
      if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    }
    const query = qs.toString() ? `?${qs.toString()}` : '';
    const res = await request<{ items: TransactionDTO[]; total: number }>(
      `/api/ledgers/${ledgerId}/transactions${query}`,
    );
    return { transactions: res.items ?? [], total: res.total ?? 0 };
  },

  async createTransaction(
    ledgerId: string,
    payload: TransactionUpsertPayload,
  ): Promise<TransactionDTO> {
    const res = await request<{ transaction: TransactionDTO }>(
      `/api/ledgers/${ledgerId}/transactions`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return res.transaction;
  },

  async updateTransaction(
    ledgerId: string,
    txId: string,
    payload: Partial<TransactionUpsertPayload>,
  ): Promise<TransactionDTO> {
    const res = await request<{ transaction: TransactionDTO }>(
      `/api/ledgers/${ledgerId}/transactions/${txId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
    return res.transaction;
  },

  async deleteTransaction(ledgerId: string, txId: string): Promise<void> {
    await request(`/api/ledgers/${ledgerId}/transactions/${txId}`, { method: 'DELETE' });
  },

  async batchEditTransactions(ledgerId: string, payload: BatchEditPayload): Promise<void> {
    await request(`/api/ledgers/${ledgerId}/transactions/batch-edit`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Summary & Calendar
  async getSummary(
    ledgerId: string,
    params?: { startDate?: string; endDate?: string },
  ): Promise<LedgerSummaryDTO> {
    const qs = new URLSearchParams();
    if (params?.startDate) qs.set('startDate', params.startDate);
    if (params?.endDate) qs.set('endDate', params.endDate);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request<LedgerSummaryDTO>(`/api/ledgers/${ledgerId}/summary${query}`);
  },

  async getCalendar(ledgerId: string, month: string): Promise<CalendarResponseDTO> {
    return request<CalendarResponseDTO>(
      `/api/ledgers/${ledgerId}/calendar?month=${encodeURIComponent(month)}`,
    );
  },

  async getCalendarYear(
    ledgerId: string,
    year: number | string,
  ): Promise<CalendarYearResponseDTO> {
    return request<CalendarYearResponseDTO>(
      `/api/ledgers/${ledgerId}/calendar?year=${encodeURIComponent(String(year))}`,
    );
  },

  // Attachments
  async listAttachments(ledgerId: string, transactionId?: string): Promise<AttachmentDTO[]> {
    const qs = transactionId ? `?transactionId=${encodeURIComponent(transactionId)}` : '';
    const res = await request<{ attachments: AttachmentDTO[] }>(
      `/api/ledgers/${ledgerId}/attachments${qs}`,
    );
    return res.attachments ?? [];
  },

  async uploadAttachment(
    ledgerId: string,
    payload: { filename: string; mimeType: string; dataBase64: string; transactionId?: string },
  ): Promise<AttachmentDTO> {
    const res = await request<{ attachment: AttachmentDTO }>(
      `/api/ledgers/${ledgerId}/attachments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return res.attachment;
  },

  attachmentUrl(ledgerId: string, attachmentId: string): string {
    return `/api/ledgers/${ledgerId}/attachments/${attachmentId}`;
  },

  // AA & Settlements
  async getAASummary(ledgerId: string): Promise<AASummaryDTO> {
    return request<AASummaryDTO>(`/api/ledgers/${ledgerId}/aa/summary`);
  },

  async getMemberTrace(ledgerId: string, memberId: string): Promise<MemberTraceResponseDTO> {
    return request<MemberTraceResponseDTO>(`/api/ledgers/${ledgerId}/aa/trace/${memberId}`);
  },

  async listSettlements(ledgerId: string): Promise<SettlementDTO[]> {
    const res = await request<{ settlements: SettlementDTO[] }>(
      `/api/ledgers/${ledgerId}/settlements`,
    );
    return res.settlements ?? [];
  },

  async createSettlement(
    ledgerId: string,
    payload: {
      fromMemberId: string;
      toMemberId: string;
      amountCents: number;
      settledAt: string;
      note?: string;
    },
  ): Promise<SettlementDTO> {
    const res = await request<{ settlement: SettlementDTO }>(
      `/api/ledgers/${ledgerId}/settlements`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return res.settlement;
  },

  async deleteSettlement(ledgerId: string, settlementId: string): Promise<void> {
    await request(`/api/ledgers/${ledgerId}/settlements/${settlementId}`, { method: 'DELETE' });
  },

  // Recurring & Templates
  async listRecurring(ledgerId: string): Promise<RecurringRuleDTO[]> {
    const res = await request<{ rules: RecurringRuleDTO[] }>(`/api/ledgers/${ledgerId}/recurring`);
    return res.rules ?? [];
  },

  async createRecurring(
    ledgerId: string,
    payload: {
      name: string;
      type: TransactionType;
      amountCents: number;
      categoryId?: string | null;
      accountId?: string | null;
      frequency: RecurringFrequency;
      nextRunDate: string;
      note?: string;
    },
  ): Promise<RecurringRuleDTO> {
    const res = await request<{ rule: RecurringRuleDTO }>(`/api/ledgers/${ledgerId}/recurring`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.rule;
  },

  async updateRecurring(
    ledgerId: string,
    ruleId: string,
    payload: Partial<{ isActive: boolean; name: string; amountCents: number; nextRunDate: string }>,
  ): Promise<RecurringRuleDTO> {
    const res = await request<{ rule: RecurringRuleDTO }>(
      `/api/ledgers/${ledgerId}/recurring/${ruleId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
    return res.rule;
  },

  async deleteRecurring(ledgerId: string, ruleId: string): Promise<void> {
    await request(`/api/ledgers/${ledgerId}/recurring/${ruleId}`, { method: 'DELETE' });
  },

  async runDueRecurring(ledgerId: string): Promise<{ generatedCount: number }> {
    return request<{ generatedCount: number }>(`/api/ledgers/${ledgerId}/recurring/run-due`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  async listTemplates(ledgerId: string): Promise<QuickTemplateDTO[]> {
    const res = await request<{ templates: QuickTemplateDTO[] }>(
      `/api/ledgers/${ledgerId}/templates`,
    );
    return res.templates ?? [];
  },

  async createTemplate(
    ledgerId: string,
    payload: {
      name: string;
      type: TransactionType;
      amountCents?: number | null;
      categoryId?: string | null;
      accountId?: string | null;
      note?: string;
      tagIds?: string[];
    },
  ): Promise<QuickTemplateDTO> {
    const res = await request<{ template: QuickTemplateDTO }>(`/api/ledgers/${ledgerId}/templates`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.template;
  },

  async reorderTemplates(ledgerId: string, ids: string[]): Promise<void> {
    await request(`/api/ledgers/${ledgerId}/templates/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ ids }),
    });
  },

  async deleteTemplate(ledgerId: string, templateId: string): Promise<void> {
    await request(`/api/ledgers/${ledgerId}/templates/${templateId}`, { method: 'DELETE' });
  },

  // Export
  async downloadExport(
    ledgerId: string,
    format: 'json' | 'csv' | 'xlsx',
    ledgerName: string,
    options?: {
      startDate?: string;
      endDate?: string;
      types?: TransactionType[];
      onlySplit?: boolean;
      memberId?: string;
      categoryId?: string;
      sheets?: Array<'transactions' | 'aa' | 'settlements' | 'summary'>;
    },
  ): Promise<void> {
    const token = getStoredToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;

    const qs = new URLSearchParams({ format });
    if (options?.startDate) qs.set('startDate', options.startDate);
    if (options?.endDate) qs.set('endDate', options.endDate);
    if (options?.types && options.types.length > 0 && options.types.length < 5) {
      qs.set('types', options.types.join(','));
    }
    if (options?.onlySplit) qs.set('onlySplit', 'true');
    if (options?.memberId) qs.set('memberId', options.memberId);
    if (options?.categoryId) qs.set('categoryId', options.categoryId);
    if (options?.sheets && options.sheets.length > 0) {
      qs.set('sheets', options.sheets.join(','));
    }

    const res = await fetch(`/api/ledgers/${ledgerId}/export?${qs.toString()}`, {
      credentials: 'include',
      headers,
    });
    if (!res.ok) throw new ApiError(`Export failed (${res.status})`, res.status);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = ledgerName.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'ledger';
    const rangeTag =
      options?.startDate || options?.endDate
        ? `-${options.startDate || 'start'}_${options.endDate || 'end'}`
        : '';
    a.download = `bookisle-${safeName}${rangeTag}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
