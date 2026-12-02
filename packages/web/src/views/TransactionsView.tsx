import * as React from 'react';
import {
  CheckSquare,
  Filter,
  Paperclip,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api, type TransactionQueryParams } from '../lib/api';
import { formatMoney, formatShortDate } from '../lib/format';
import type { ReimbursementStatus, TransactionDTO, TransactionType } from '../lib/types';
import { cn } from '../lib/utils';
import { formatTemplate, useT } from '../i18n';
import { useLedgerStore } from '../store/useLedgerStore';
import { useUiStore } from '../store/useUiStore';
import { Panel } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Checkbox } from '../components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Calendar } from '../components/ui/calendar';
import { DatePicker } from '../components/ui/date-picker';
import { TransactionsListSkeleton } from '../components/ui/skeleton';
import { SmoothCollapse, TextSwap } from '../components/ui/transitions';

export function TransactionsView() {
  const { t } = useT();
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const categories = useLedgerStore((s) => s.categories);
  const accounts = useLedgerStore((s) => s.accounts);
  const tags = useLedgerStore((s) => s.tags);
  const members = useLedgerStore((s) => s.members);
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);

  const ledgerSubPage = useUiStore((s) => s.domainSubPages.ledger);
  const navigate = useUiStore((s) => s.navigate);
  const openTxEditor = useUiStore((s) => s.openTxEditor);
  const openReceiptModal = useUiStore((s) => s.openReceiptModal);
  const globalSearchQuery = useUiStore((s) => s.globalSearchQuery);
  const setGlobalSearchQuery = useUiStore((s) => s.setGlobalSearchQuery);
  const batchMode = useUiStore((s) => s.batchMode);
  const setBatchMode = useUiStore((s) => s.setBatchMode);
  const selectedTxIds = useUiStore((s) => s.selectedTxIds);
  const toggleSelectTx = useUiStore((s) => s.toggleSelectTx);
  const setSelectedTxIds = useUiStore((s) => s.setSelectedTxIds);
  const clearSelection = useUiStore((s) => s.clearSelection);
  const pushToast = useUiStore((s) => s.pushToast);

  // Filters (synced with global ⌘K search bar + Tier-2 ledger sub-page preset)
  const q = globalSearchQuery;
  const setQ = setGlobalSearchQuery;
  const [typeFilter, setTypeFilter] = React.useState<string>('all');
  const [categoryFilter, setCategoryFilter] = React.useState<string>('all');
  const [tagFilter, setTagFilter] = React.useState<string>('all');
  const [memberFilter, setMemberFilter] = React.useState<string>('all');
  const [reimbFilter, setReimbFilter] = React.useState<string>(() =>
    ledgerSubPage === 'pending-reimbursement' ? 'pending' : 'all',
  );
  const [onlySplit, setOnlySplit] = React.useState<boolean>(() => ledgerSubPage === 'aa-only');
  const [startDate, setStartDate] = React.useState('');
  const [endDate, setEndDate] = React.useState('');

  React.useEffect(() => {
    if (ledgerSubPage === 'aa-only') {
      setOnlySplit(true);
      setReimbFilter('all');
    } else if (ledgerSubPage === 'pending-reimbursement') {
      setOnlySplit(false);
      setReimbFilter('pending');
    } else if (ledgerSubPage === 'transactions') {
      setOnlySplit(false);
      setReimbFilter('all');
    }
  }, [ledgerSubPage]);

  // Batch edit local popover state
  const [batchDateValue, setBatchDateValue] = React.useState('');
  const [batchBusy, setBatchBusy] = React.useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = React.useState(false);

  const [transactions, setTransactions] = React.useState<TransactionDTO[]>([]);
  const [loading, setLoading] = React.useState(true);

  const secondaryFilterCount =
    (typeFilter !== 'all' ? 1 : 0) +
    (categoryFilter !== 'all' ? 1 : 0) +
    (tagFilter !== 'all' ? 1 : 0) +
    (memberFilter !== 'all' ? 1 : 0) +
    (reimbFilter !== 'all' ? 1 : 0) +
    (onlySplit ? 1 : 0) +
    (startDate ? 1 : 0) +
    (endDate ? 1 : 0);

  const hasActiveFilters = Boolean(q) || secondaryFilterCount > 0;

  const handleToggleOnlySplit = () => {
    if (onlySplit && ledgerSubPage === 'aa-only') {
      navigate('ledger', 'transactions');
      return;
    }
    setOnlySplit((v) => !v);
  };

  const handleReimbChange = (val: string) => {
    if (val === 'all' && ledgerSubPage === 'pending-reimbursement') {
      navigate('ledger', 'transactions');
      return;
    }
    setReimbFilter(val);
  };

  const resetFilters = () => {
    setQ('');
    setTypeFilter('all');
    setCategoryFilter('all');
    setTagFilter('all');
    setMemberFilter('all');
    setReimbFilter('all');
    setOnlySplit(false);
    setStartDate('');
    setEndDate('');
    if (ledgerSubPage !== 'transactions') {
      navigate('ledger', 'transactions');
    }
  };

  React.useEffect(() => {
    if (!activeLedgerId) return;
    let cancelled = false;
    setLoading(true);
    const params: TransactionQueryParams = { pageSize: 200 };
    if (q.trim()) params.q = q.trim();
    if (typeFilter !== 'all') params.type = typeFilter as TransactionType;
    if (categoryFilter !== 'all') params.categoryId = categoryFilter;
    if (tagFilter !== 'all') params.tagId = tagFilter;
    if (memberFilter !== 'all') params.memberId = memberFilter;
    if (reimbFilter !== 'all') params.reimbursementStatus = reimbFilter as ReimbursementStatus;
    if (onlySplit) params.isSplit = true;
    if (startDate) params.startDate = startDate;
    if (endDate) params.endDate = endDate;

    api
      .listTransactions(activeLedgerId, params)
      .then((res) => {
        if (!cancelled) {
          setTransactions(res.transactions);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    activeLedgerId,
    q,
    typeFilter,
    categoryFilter,
    tagFilter,
    memberFilter,
    reimbFilter,
    onlySplit,
    startDate,
    endDate,
    revision,
  ]);

  const catName = (id: string | null) =>
    id ? categories.find((c) => c.id === id)?.name ?? t.common.none : t.common.none;
  const accName = (id: string | null | undefined) =>
    id ? accounts.find((a) => a.id === id)?.name ?? '' : '';
  const memberName = (id: string) => members.find((m) => m.id === id)?.displayName ?? '';

  const allSelected =
    transactions.length > 0 && transactions.every((tx) => selectedTxIds.includes(tx.id));

  const runBatchEdit = async (
    payload: Omit<Parameters<typeof api.batchEditTransactions>[1], 'transactionIds'>,
  ) => {
    if (!activeLedgerId || selectedTxIds.length === 0) return;
    setBatchBusy(true);
    try {
      await api.batchEditTransactions(activeLedgerId, {
        transactionIds: selectedTxIds,
        ...payload,
      });
      bumpRevision();
      clearSelection();
      pushToast(t.common.save, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Batch failed', 'crimson');
    } finally {
      setBatchBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Mobile-only quick sub-page preset switcher (mirrors Desktop Tier-2 ledger presets) */}
      <div className="flex items-center gap-1.5 overflow-x-auto overflow-y-hidden pb-0.5 md:hidden">
        {(
          [
            { id: 'transactions', label: t.nav.subPages.transactions },
            { id: 'aa-only', label: t.nav.subPages['aa-only'] },
            { id: 'pending-reimbursement', label: t.nav.subPages['pending-reimbursement'] },
          ] as const
        ).map((pill) => {
          const active = ledgerSubPage === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => navigate('ledger', pill.id)}
              className={cn(
                't-btn shrink-0 rounded-[7px] border px-2.5 py-1 text-xs font-medium',
                active
                  ? 'border-gray-12 bg-gray-12 text-gray-1'
                  : 'border-gray-6 bg-card text-gray-11 hover:text-gray-12',
              )}
            >
              {pill.label}
            </button>
          );
        })}
      </div>

      {/* Search + Batch toggle toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-11"
            strokeWidth={1.6}
          />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t.tx.searchPlaceholder}
            className="pl-8"
            data-testid="tx-search-input"
          />
        </div>

        <Button
          variant={mobileFiltersOpen || secondaryFilterCount > 0 ? 'primary' : 'secondary'}
          size="md"
          onClick={() => setMobileFiltersOpen((v) => !v)}
          className="md:hidden"
          data-testid="mobile-filters-toggle"
        >
          <Filter className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>{t.tx.filter}</span>
          {secondaryFilterCount > 0 && (
            <span className="money-num rounded-full bg-card px-1.5 text-xs font-semibold text-gray-12">
              {secondaryFilterCount}
            </span>
          )}
        </Button>

        <Button
          variant={onlySplit ? 'primary' : 'secondary'}
          size="md"
          onClick={handleToggleOnlySplit}
          className="hidden md:inline-flex"
          data-testid="filter-only-split"
        >
          {t.tx.onlySplit}
        </Button>

        <Button
          variant={batchMode ? 'primary' : 'secondary'}
          size="md"
          onClick={() => setBatchMode(!batchMode)}
          data-testid="batch-mode-btn"
        >
          <CheckSquare className="h-4 w-4" strokeWidth={1.6} />
          <TextSwap textKey={batchMode ? 'exit' : 'enter'}>
            {batchMode ? t.tx.exitBatch : t.tx.batchEdit}
          </TextSwap>
        </Button>
      </div>

      {/* Compact filter strip (always visible on md+, collapsible on mobile so rows stay above fold) */}
      <div className={cn('flex-wrap items-center gap-2', mobileFiltersOpen ? 'flex' : 'hidden md:flex')}>
        <Button
          variant={onlySplit ? 'primary' : 'secondary'}
          size="sm"
          onClick={handleToggleOnlySplit}
          className="md:hidden"
        >
          {t.tx.onlySplit}
        </Button>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="h-7 w-[112px] text-xs">
            <SelectValue placeholder={t.common.type} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {t.common.type}: {t.common.all}
            </SelectItem>
            {(['expense', 'income', 'transfer', 'refund', 'reimbursement'] as TransactionType[]).map(
              (tp) => (
                <SelectItem key={tp} value={tp}>
                  {t.tx.types[tp]}
                </SelectItem>
              ),
            )}
          </SelectContent>
        </Select>

        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="h-7 w-[124px] text-xs">
            <SelectValue placeholder={t.tx.category} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {t.tx.category}: {t.common.all}
            </SelectItem>
            {categories.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {tags.length > 0 && (
          <Select value={tagFilter} onValueChange={setTagFilter}>
            <SelectTrigger className="h-7 w-[116px] text-xs">
              <SelectValue placeholder={t.tx.tags} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {t.tx.tags}: {t.common.all}
              </SelectItem>
              {tags.map((tag) => (
                <SelectItem key={tag.id} value={tag.id}>
                  #{tag.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {members.length > 1 && (
          <Select value={memberFilter} onValueChange={setMemberFilter}>
            <SelectTrigger className="h-7 w-[116px] text-xs">
              <SelectValue placeholder={t.ledger.members} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {t.ledger.members}: {t.common.all}
              </SelectItem>
              {members.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.displayName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <Select value={reimbFilter} onValueChange={handleReimbChange}>
          <SelectTrigger className="h-7 w-[124px] text-xs">
            <SelectValue placeholder={t.tx.batchReimbursement} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {t.tx.batchReimbursement}: {t.common.all}
            </SelectItem>
            <SelectItem value="pending">{t.tx.reimbursementStatus.pending}</SelectItem>
            <SelectItem value="reimbursed">{t.tx.reimbursementStatus.reimbursed}</SelectItem>
          </SelectContent>
        </Select>

        <DatePicker
          value={startDate}
          onChange={setStartDate}
          clearable
          size="sm"
          placeholder={t.tx.startDate}
          className="w-[138px]"
          aria-label={t.tx.startDate}
          data-testid="tx-filter-start-date"
        />
        <DatePicker
          value={endDate}
          onChange={setEndDate}
          clearable
          size="sm"
          placeholder={t.tx.endDate}
          className="w-[138px]"
          aria-label={t.tx.endDate}
          data-testid="tx-filter-end-date"
        />

        {hasActiveFilters && (
          <Button variant="ghost" size="sm" onClick={resetFilters}>
            <X className="h-3.5 w-3.5" strokeWidth={1.6} />
            {t.tx.clearFilters}
          </Button>
        )}
      </div>

      {/* Smoothly collapsing Batch Action Bar (monochrome gray-white) */}
      <SmoothCollapse open={batchMode}>
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-gray-6 bg-well px-3 py-2"
          data-testid="batch-action-bar"
        >
          <div className="flex items-center gap-2.5">
            <Checkbox
              checked={allSelected}
              onCheckedChange={(checked) =>
                setSelectedTxIds(checked === true ? transactions.map((tx) => tx.id) : [])
              }
            />
            <span className="text-xs font-medium text-gray-12">
              {formatTemplate(t.tx.selectedCount, { count: selectedTxIds.length })}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Select
              disabled={batchBusy || selectedTxIds.length === 0}
              onValueChange={(catId) => void runBatchEdit({ categoryId: catId })}
            >
              <SelectTrigger className="h-7 w-[112px] bg-card text-xs">
                <SelectValue placeholder={t.tx.batchCategory} />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {tags.length > 0 && (
              <Select
                disabled={batchBusy || selectedTxIds.length === 0}
                onValueChange={(tagId) => void runBatchEdit({ addTagIds: [tagId] })}
              >
                <SelectTrigger className="h-7 w-[104px] bg-card text-xs">
                  <SelectValue placeholder={t.tx.batchAddTag} />
                </SelectTrigger>
                <SelectContent>
                  {tags.map((tag) => (
                    <SelectItem key={tag.id} value={tag.id}>
                      #{tag.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={batchBusy || selectedTxIds.length === 0}
                >
                  {t.tx.batchDate}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="end">
                <Calendar
                  mode="single"
                  selected={
                    batchDateValue && /^\d{4}-\d{2}-\d{2}$/.test(batchDateValue)
                      ? new Date(
                          Number.parseInt(batchDateValue.slice(0, 4), 10),
                          Number.parseInt(batchDateValue.slice(5, 7), 10) - 1,
                          Number.parseInt(batchDateValue.slice(8, 10), 10),
                        )
                      : undefined
                  }
                  onSelect={(day) => {
                    if (!day) return;
                    const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
                    setBatchDateValue(iso);
                  }}
                />
                <div className="border-t border-gray-6 p-2">
                  <Button
                    variant="primary"
                    size="sm"
                    className="w-full"
                    disabled={!batchDateValue}
                    onClick={() => void runBatchEdit({ occurredAt: batchDateValue })}
                  >
                    {t.common.apply}
                  </Button>
                </div>
              </PopoverContent>
            </Popover>

            <Select
              disabled={batchBusy || selectedTxIds.length === 0}
              onValueChange={(st) =>
                void runBatchEdit({ reimbursementStatus: st as ReimbursementStatus })
              }
            >
              <SelectTrigger className="h-7 w-[112px] bg-card text-xs">
                <SelectValue placeholder={t.tx.batchReimbursement} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t.tx.reimbursementStatus.none}</SelectItem>
                <SelectItem value="pending">{t.tx.reimbursementStatus.pending}</SelectItem>
                <SelectItem value="reimbursed">{t.tx.reimbursementStatus.reimbursed}</SelectItem>
              </SelectContent>
            </Select>

            <Button
              variant="destructiveSoft"
              size="sm"
              disabled={batchBusy || selectedTxIds.length === 0}
              onClick={() => void runBatchEdit({ delete: true })}
              data-testid="batch-delete-btn"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
              {t.tx.batchDelete}
            </Button>
          </div>
        </div>
      </SmoothCollapse>

      {/* Transaction Table Panel */}
      <Panel className="overflow-hidden">
        {loading ? (
          <TransactionsListSkeleton rows={6} />
        ) : transactions.length === 0 ? (
          <div className="p-8 text-center text-xs text-gray-11">{t.tx.noTransactions}</div>
        ) : (
          <div className="divide-y divide-gray-6">
            {transactions.map((tx) => {
              const isPositive = tx.type === 'income' || tx.type === 'refund';
              const isTransfer = tx.type === 'transfer';
              const payers = tx.splitResult?.payers ?? [];
              const payerLabel =
                payers.length > 0
                  ? payers.map((p) => memberName(p.memberId)).filter(Boolean).join(', ')
                  : '';
              const txTagNames = (tx.tags ?? [])
                .map((x) => x.name)
                .concat(
                  (tx.tagIds ?? [])
                    .filter((id) => !(tx.tags ?? []).some((x) => x.id === id))
                    .map((id) => tags.find((x) => x.id === id)?.name ?? '')
                    .filter(Boolean),
                );
              const selected = selectedTxIds.includes(tx.id);

              return (
                <div
                  key={tx.id}
                  className={cn(
                    'group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-gray-2',
                    selected && 'bg-well',
                  )}
                  data-testid={`tx-row-${tx.id}`}
                >
                  {batchMode && (
                    <Checkbox
                      checked={selected}
                      onCheckedChange={() => toggleSelectTx(tx.id)}
                    />
                  )}

                  <button
                    type="button"
                    onClick={() => (batchMode ? toggleSelectTx(tx.id) : openTxEditor({ tx }))}
                    className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-base font-medium text-gray-12">
                          {tx.note ||
                            (isTransfer
                              ? `${accName(tx.fromAccountId ?? tx.accountId)} -> ${accName(tx.toAccountId)}`
                              : tx.categoryName || catName(tx.categoryId))}
                        </span>
                        <Badge variant="neutral">{t.tx.types[tx.type]}</Badge>
                        {tx.isSplit && (
                          <Badge variant="strong">
                            {t.tx.splitTag}
                            {tx.splitMode ? ` ${t.split.modes[tx.splitMode]}` : ''}
                          </Badge>
                        )}
                        {tx.reimbursementStatus === 'pending' && (
                          <Badge variant="amber">{t.tx.reimbursementStatus.pending}</Badge>
                        )}
                        {tx.reimbursementStatus === 'reimbursed' && (
                          <Badge variant="jade">{t.tx.reimbursementStatus.reimbursed}</Badge>
                        )}
                        {txTagNames.map((name) => (
                          <span key={name} className="text-xs text-gray-11">
                            #{name}
                          </span>
                        ))}
                        {((tx.attachments && tx.attachments.length > 0) ||
                          (tx.attachmentIds && tx.attachmentIds.length > 0)) && (
                          <Paperclip className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.6} />
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-11">
                        <span className="money-num">{formatShortDate(tx.occurredAt)}</span>
                        {!isTransfer && <span>{catName(tx.categoryId)}</span>}
                        {tx.accountId && <span>{accName(tx.accountId)}</span>}
                        {payerLabel && (
                          <span>
                            {tx.type === 'income' || tx.type === 'refund'
                              ? t.tx.receiver
                              : t.tx.payer}{' '}
                            {payerLabel}
                          </span>
                        )}
                      </div>
                    </div>

                    <div
                      className={cn(
                        'money-num shrink-0 text-right text-base font-semibold',
                        isPositive
                          ? 'text-jade-11'
                          : isTransfer
                            ? 'text-gray-11'
                            : 'text-gray-12',
                      )}
                    >
                      {isPositive
                        ? formatMoney(tx.amountCents, { showSign: true })
                        : isTransfer
                          ? formatMoney(tx.amountCents)
                          : `-${formatMoney(tx.amountCents)}`}
                    </div>
                  </button>

                  {!batchMode && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="iconSm"
                        onClick={() => openReceiptModal(tx)}
                        title={t.tx.printReceipt}
                        aria-label={t.tx.printReceipt}
                        className="text-gray-10 hover:text-gray-12"
                        data-testid={`tx-print-receipt-${tx.id}`}
                      >
                        <Printer className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </Button>
                      {tx.type === 'expense' && (
                        <Button
                          variant="ghost"
                          size="iconSm"
                          onClick={() => openTxEditor({ defaultType: 'refund', relatedTx: tx })}
                          title={t.tx.refundAction}
                          className="text-gray-10 hover:text-gray-12"
                        >
                          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}
