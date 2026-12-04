import * as React from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, formatShortDate, getInitials, getMemberNetCents } from '../lib/format';
import type { AASummaryDTO, SettlementDTO } from '../lib/types';
import { cn } from '../lib/utils';
import { formatTemplate, useT } from '../i18n';
import { useLedgerStore } from '../store/useLedgerStore';
import { useUiStore } from '../store/useUiStore';
import { Panel, PanelBody, PanelHeader } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { AACenterSkeleton } from '../components/ui/skeleton';
import { AnimatedMoney, SmoothCollapse } from '../components/ui/transitions';

/**
 * Simple Mode — Focused AA View (`分账`).
 * Shows Member Balances (clickable for trace), Simplified Settlements,
 * and a compact collapsible Settlement History below.
 */
export function SimpleAAView() {
  const { t } = useT();
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const members = useLedgerStore((s) => s.members);
  const revision = useLedgerStore((s) => s.revision);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);

  const openMemberTrace = useUiStore((s) => s.openMemberTrace);
  const openSettlementModal = useUiStore((s) => s.openSettlementModal);
  const pushToast = useUiStore((s) => s.pushToast);

  const [aaSummary, setAASummary] = React.useState<AASummaryDTO | null>(null);
  const [settlements, setSettlements] = React.useState<SettlementDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [historyOpen, setHistoryOpen] = React.useState(false);

  React.useEffect(() => {
    if (!activeLedgerId) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([
      api.getAASummary(activeLedgerId).catch(() => null),
      api.listSettlements(activeLedgerId).catch(() => []),
    ]).then(([aaRes, settleRes]) => {
      if (cancelled) return;
      setAASummary(aaRes);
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

  const simplifiedDebts = aaSummary?.simplifiedDebts ?? [];

  return (
    <div className="space-y-4" data-testid="simple-aa-view">
      {/* 1. Member Net Balances */}
      <div className="space-y-2">
        <div className="text-xs font-medium text-gray-11">{t.aa.memberBalances}</div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2.5">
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
                data-testid={`simple-member-card-${mb.memberId}`}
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

      {/* 2. Simplified Settlement Suggestions */}
      <Panel className="overflow-hidden">
        <PanelHeader>
          <div className="flex items-center gap-2">
            <span className="text-base font-semibold text-gray-12">{t.aa.simplifiedDebts}</span>
            <Badge variant="neutral">
              {simplifiedDebts.length === 0
                ? t.aa.allSettled
                : formatTemplate(t.aa.transferCount, { count: simplifiedDebts.length })}
            </Badge>
          </div>
        </PanelHeader>

        {simplifiedDebts.length === 0 ? (
          <PanelBody className="py-6 text-center text-xs text-jade-11">{t.aa.allSettled}</PanelBody>
        ) : (
          <div className="divide-y divide-gray-6" data-testid="simple-aa-debts-list">
            {simplifiedDebts.map((edge, idx) => (
              <div
                key={`${edge.fromMemberId}-${edge.toMemberId}-${idx}`}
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
                    data-testid={`simple-partial-settle-${idx}`}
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
                    data-testid={`simple-full-settle-${idx}`}
                  >
                    {t.aa.fullSettle}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* 3. Compact Collapsible Settlement History */}
      <Panel className="overflow-hidden">
        <button
          type="button"
          onClick={() => setHistoryOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 bg-rail px-4 py-2.5 text-left transition-colors hover:bg-well"
          data-testid="simple-settlement-history-toggle"
        >
          <div className="flex items-center gap-2">
            <span className="text-base font-semibold text-gray-12">
              {t.interfaceMode.showSettlementHistory}
            </span>
            <Badge variant="neutral" className="money-num">
              {settlements.length}
            </Badge>
          </div>
          <ChevronDown
            className={cn(
              'h-4 w-4 text-gray-11 transition-transform duration-200',
              historyOpen && 'rotate-180',
            )}
            strokeWidth={1.6}
          />
        </button>

        <SmoothCollapse open={historyOpen}>
          <div className="border-t border-gray-6">
            {settlements.length === 0 ? (
              <PanelBody className="py-5 text-center text-xs text-gray-11">
                {t.common.empty}
              </PanelBody>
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
          </div>
        </SmoothCollapse>
      </Panel>
    </div>
  );
}
