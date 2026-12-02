import * as React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  Printer,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, formatShortDate, getInitials, getMemberNetCents } from '../lib/format';
import type { AASummaryDTO, SettlementDTO, TransactionDTO } from '../lib/types';
import { cn } from '../lib/utils';
import { formatTemplate, useT } from '../i18n';
import { useLedgerStore } from '../store/useLedgerStore';
import { useUiStore, type AASubPage } from '../store/useUiStore';
import { Panel, PanelBody, PanelHeader } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { AnimatedMoney, CardResize } from '../components/ui/transitions';
import { AACenterSkeleton } from '../components/ui/skeleton';

export function AACenterView() {
  const { t } = useT();
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const members = useLedgerStore((s) => s.members);
  const categories = useLedgerStore((s) => s.categories);
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);

  const aaSubPage = useUiStore((s) => s.domainSubPages.aa);
  const navigate = useUiStore((s) => s.navigate);
  const openMemberTrace = useUiStore((s) => s.openMemberTrace);
  const openSettlementModal = useUiStore((s) => s.openSettlementModal);
  const openTxEditor = useUiStore((s) => s.openTxEditor);
  const openReceiptModal = useUiStore((s) => s.openReceiptModal);
  const pushToast = useUiStore((s) => s.pushToast);

  const [aaSummary, setAASummary] = React.useState<AASummaryDTO | null>(null);
  const [splitTxs, setSplitTxs] = React.useState<TransactionDTO[]>([]);
  const [settlements, setSettlements] = React.useState<SettlementDTO[]>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    if (!activeLedgerId) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([
      api.getAASummary(activeLedgerId).catch(() => null),
      api.listTransactions(activeLedgerId, { isSplit: true, pageSize: 100 }).catch(() => ({
        transactions: [],
        total: 0,
      })),
      api.listSettlements(activeLedgerId).catch(() => []),
    ]).then(([aaRes, txRes, settleRes]) => {
      if (cancelled) return;
      setAASummary(aaRes);
      setSplitTxs(txRes.transactions);
      setSettlements(settleRes);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [activeLedgerId, revision]);

  const memberName = (id: string) =>
    members.find((m) => m.id === id)?.displayName ??
    aaSummary?.members.find((m) => m.memberId === id)?.displayName ??
    id;

  const catName = (id: string | null) =>
    id ? categories.find((c) => c.id === id)?.name ?? t.common.none : t.common.none;

  const totalReceivable = React.useMemo(() => {
    if (!aaSummary) return 0;
    if (typeof aaSummary.stats?.totalReceivableCents === 'number') {
      return aaSummary.stats.totalReceivableCents;
    }
    return aaSummary.members.reduce((acc, m) => acc + Math.max(0, getMemberNetCents(m)), 0);
  }, [aaSummary]);

  const totalPayable = React.useMemo(() => {
    if (!aaSummary) return 0;
    if (typeof aaSummary.stats?.totalPayableCents === 'number') {
      return aaSummary.stats.totalPayableCents;
    }
    return aaSummary.members.reduce((acc, m) => acc + Math.max(0, -getMemberNetCents(m)), 0);
  }, [aaSummary]);

  const simplifiedCount = aaSummary?.simplifiedDebts.length ?? 0;
  const activeDebts =
    aaSubPage === 'pairwise'
      ? aaSummary?.pairwiseDebts ?? []
      : aaSummary?.simplifiedDebts ?? [];

  const handleVoidSettlement = async (id: string) => {
    if (!activeLedgerId) return;
    try {
      await api.deleteSettlement(activeLedgerId, id);
      bumpRevision();
      pushToast(t.aa.voidSettlement, 'neutral');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    }
  };

  if (loading && !aaSummary) {
    return <AACenterSkeleton />;
  }

  const balanced = aaSummary?.balanced ?? true;

  const mobileSubPages: Array<{ id: AASubPage; label: string }> = [
    { id: 'balances', label: t.nav.subPages.balances },
    { id: 'simplified', label: t.nav.subPages.simplified },
    { id: 'pairwise', label: t.nav.subPages.pairwise },
    { id: 'split-bills', label: `${t.nav.subPages['split-bills']} (${splitTxs.length})` },
    { id: 'settlements', label: `${t.nav.subPages.settlements} (${settlements.length})` },
  ];

  return (
    <div className="space-y-4">
      {/* Mobile-only sub-page pill bar (Desktop uses Tier-2 sidebar directly with zero duplication) */}
      <div className="flex items-center gap-1.5 overflow-x-auto overflow-y-hidden pb-0.5 md:hidden">
        {mobileSubPages.map((item) => {
          const active = aaSubPage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate('aa', item.id)}
              className={cn(
                't-btn shrink-0 rounded-[7px] border px-2.5 py-1 text-xs font-medium',
                active
                  ? 'border-gray-12 bg-gray-12 text-gray-1'
                  : 'border-gray-6 bg-card text-gray-11 hover:text-gray-12',
              )}
              data-testid={`mobile-aa-tab-${item.id}`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Clean Monochrome AA Summary Strip */}
      <Panel className="p-3.5" data-testid="aa-summary-strip">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-base font-semibold text-gray-12">{t.aa.title}</span>
            <Badge variant="neutral">
              {simplifiedCount === 0
                ? t.aa.allSettled
                : formatTemplate(t.aa.transferCount, { count: simplifiedCount })}
            </Badge>
            {!balanced && (
              <Badge variant="crimson">
                <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>{t.aa.imbalanced}</span>
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-5 text-xs money-num">
            <div className="flex items-center gap-1.5">
              <span className="text-gray-11">{t.aa.totalReceivable}</span>
              <AnimatedMoney
                value={formatMoney(totalReceivable, { showSign: totalReceivable > 0 })}
                className="text-base font-semibold text-jade-11"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-gray-11">{t.aa.totalPayable}</span>
              <AnimatedMoney
                value={totalPayable > 0 ? `-${formatMoney(totalPayable)}` : formatMoney(0)}
                className="text-base font-semibold text-crimson-11"
              />
            </div>
          </div>
        </div>
      </Panel>

      {/* Sub-page 1: Member Net Balances */}
      {aaSubPage === 'balances' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-gray-11">{t.aa.memberBalances}</span>
            {simplifiedCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('aa', 'simplified')}
                data-testid="aa-jump-simplified"
              >
                <span>{t.aa.simplifiedDebts}</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Button>
            )}
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-2.5">
            {(aaSummary?.members ?? []).map((mb) => {
              const net = getMemberNetCents(mb);
              const memberInfo = members.find((m) => m.id === mb.memberId);
              const name = memberName(mb.memberId);
              return (
                <button
                  key={mb.memberId}
                  type="button"
                  onClick={() => openMemberTrace(mb.memberId)}
                  className="t-btn flex flex-col justify-between gap-2.5 rounded-[8px] border border-gray-6 bg-card p-3 text-left hover:border-gray-8 hover:bg-gray-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8"
                  data-testid={`member-balance-card-${mb.memberId}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="t-avatar-item flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-gray-6 bg-well text-xs font-medium text-gray-12">
                        {getInitials(name)}
                      </span>
                      <span className="truncate text-base font-medium text-gray-12">{name}</span>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-gray-11">
                      <span>{t.aa.balanceTrace}</span>
                      <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.6} />
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-gray-11">
                        {net > 0 ? t.split.receivable : net < 0 ? t.split.payable : t.split.even}
                      </span>
                      {memberInfo?.isVirtual && (
                        <Badge variant="neutral">{t.ledger.virtualMember}</Badge>
                      )}
                    </div>
                    <AnimatedMoney
                      value={net > 0 ? formatMoney(net, { showSign: true }) : formatMoney(net)}
                      className={cn(
                        'text-title font-semibold',
                        net > 0 ? 'text-jade-11' : net < 0 ? 'text-crimson-11' : 'text-gray-11',
                      )}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Sub-page 2 & 3: Simplified or Pairwise Debt Breakdown */}
      {(aaSubPage === 'simplified' || aaSubPage === 'pairwise') && (
        <Panel>
          <PanelHeader>
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold text-gray-12">
                {aaSubPage === 'simplified' ? t.aa.simplifiedDebts : t.aa.pairwiseDebts}
              </span>
              <Badge variant="neutral">
                {activeDebts.length === 0
                  ? t.aa.allSettled
                  : formatTemplate(t.aa.transferCount, { count: activeDebts.length })}
              </Badge>
            </div>
          </PanelHeader>

          <CardResize>
            {activeDebts.length === 0 ? (
              <PanelBody className="py-6 text-center text-xs text-jade-11">
                {t.aa.allSettled}
              </PanelBody>
            ) : (
              <div className="divide-y divide-gray-6" data-testid="aa-debts-list">
                {activeDebts.map((edge, idx) => (
                  <div
                    key={`${aaSubPage}-${edge.fromMemberId}-${edge.toMemberId}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                  >
                    <div className="flex items-center gap-2 text-base">
                      <button
                        type="button"
                        onClick={() => openMemberTrace(edge.fromMemberId)}
                        className="font-medium text-crimson-11 hover:underline"
                      >
                        {memberName(edge.fromMemberId)}
                      </button>
                      <ArrowRight className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.6} />
                      <button
                        type="button"
                        onClick={() => openMemberTrace(edge.toMemberId)}
                        className="font-medium text-jade-11 hover:underline"
                      >
                        {memberName(edge.toMemberId)}
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="money-num mr-2 text-base font-semibold text-gray-12">
                        {formatMoney(edge.amountCents)}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          openSettlementModal({
                            fromMemberId: edge.fromMemberId,
                            toMemberId: edge.toMemberId,
                            suggestedAmountCents: edge.amountCents,
                            partial: true,
                          })
                        }
                        data-testid={`partial-settle-${idx}`}
                      >
                        {t.aa.partialSettle}
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() =>
                          openSettlementModal({
                            fromMemberId: edge.fromMemberId,
                            toMemberId: edge.toMemberId,
                            suggestedAmountCents: edge.amountCents,
                            partial: false,
                          })
                        }
                        data-testid={`full-settle-${idx}`}
                      >
                        {t.aa.fullSettle}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardResize>
        </Panel>
      )}

      {/* Sub-page 4: AA Split Transactions */}
      {aaSubPage === 'split-bills' && (
        <Panel className="overflow-hidden">
          <PanelHeader>
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold text-gray-12">{t.aa.splitBills}</span>
              <Badge variant="neutral" className="money-num">
                {splitTxs.length}
              </Badge>
            </div>
          </PanelHeader>
          {splitTxs.length === 0 ? (
            <PanelBody className="py-6 text-center text-xs text-gray-11">{t.common.empty}</PanelBody>
          ) : (
            <div className="divide-y divide-gray-6">
              {splitTxs.map((tx) => {
                const payers = tx.splitResult?.payers ?? [];
                const isIncome = tx.type === 'income' || tx.type === 'refund';
                return (
                  <div
                    key={tx.id}
                    className="flex items-center gap-2 px-4 py-2.5 transition-colors hover:bg-gray-2"
                  >
                    <button
                      type="button"
                      onClick={() => openTxEditor({ tx })}
                      className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-base font-medium text-gray-12">
                            {tx.note || catName(tx.categoryId)}
                          </span>
                          {tx.splitMode && (
                            <Badge variant="strong">{t.split.modes[tx.splitMode]}</Badge>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-gray-11">
                          <span className="money-num">{formatShortDate(tx.occurredAt)}</span>
                          <span>
                            {isIncome ? t.tx.receiver : t.tx.payer}{' '}
                            {payers.map((p) => memberName(p.memberId)).join(', ')}
                          </span>
                        </div>
                      </div>
                      <span
                        className={cn(
                          'money-num shrink-0 text-base font-semibold',
                          isIncome ? 'text-jade-11' : 'text-gray-12',
                        )}
                      >
                        {isIncome
                          ? formatMoney(tx.amountCents, { showSign: true })
                          : `-${formatMoney(tx.amountCents)}`}
                      </span>
                    </button>
                    <Button
                      variant="ghost"
                      size="iconSm"
                      onClick={() => openReceiptModal(tx)}
                      title={t.tx.printReceipt}
                      aria-label={t.tx.printReceipt}
                      className="text-gray-10 hover:text-gray-12"
                      data-testid={`aa-print-receipt-${tx.id}`}
                    >
                      <Printer className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      )}

      {/* Sub-page 5: Settlement History */}
      {aaSubPage === 'settlements' && (
        <Panel className="overflow-hidden">
          <PanelHeader>
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold text-gray-12">{t.aa.settlementHistory}</span>
              <Badge variant="neutral" className="money-num">
                {settlements.length}
              </Badge>
            </div>
          </PanelHeader>
          {settlements.length === 0 ? (
            <PanelBody className="py-6 text-center text-xs text-gray-11">{t.common.empty}</PanelBody>
          ) : (
            <div className="divide-y divide-gray-6">
              {settlements.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 px-4 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-base font-medium text-gray-12">
                      <span>{memberName(s.fromMemberId)}</span>
                      <ArrowRight className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.6} />
                      <span>{memberName(s.toMemberId)}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-gray-11">
                      <span className="money-num">{formatShortDate(s.settledAt)}</span>
                      {s.note && <span className="truncate">{s.note}</span>}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="money-num text-base font-semibold text-jade-11">
                      {formatMoney(s.amountCents)}
                    </span>
                    <Button
                      variant="ghost"
                      size="iconSm"
                      onClick={() => void handleVoidSettlement(s.id)}
                      title={t.aa.voidSettlement}
                    >
                      <Trash2
                        className="h-3.5 w-3.5 text-gray-11 hover:text-crimson-11"
                        strokeWidth={1.6}
                      />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
