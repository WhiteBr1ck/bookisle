import * as React from 'react';
import { ArrowRightLeft, ReceiptText, X } from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, formatShortDate } from '../lib/format';
import type { MemberTraceResponseDTO } from '../lib/types';
import { cn } from '../lib/utils';
import { useT } from '../i18n';
import { useLedgerStore } from '../store/useLedgerStore';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { AnimatedMoney } from './ui/transitions';

export function MemberTracePane({
  memberId,
  onClose,
}: {
  memberId: string;
  onClose: () => void;
}) {
  const { t } = useT();
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const members = useLedgerStore((s) => s.members);
  const revision = useLedgerStore((s) => s.revision);

  const [trace, setTrace] = React.useState<MemberTraceResponseDTO | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    if (!activeLedgerId) return;
    let cancelled = false;
    setLoading(true);
    api
      .getMemberTrace(activeLedgerId, memberId)
      .then((res) => {
        if (!cancelled) {
          setTrace(res);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeLedgerId, memberId, revision]);

  const member = members.find((m) => m.id === memberId) ?? trace?.member;
  const finalBalance = trace?.finalBalanceCents ?? 0;

  return (
    <div className="flex h-full flex-col bg-card" data-testid="member-trace-pane">
      {/* Header */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-gray-6 bg-rail px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-base font-semibold text-gray-12">
            {t.aa.balanceTrace}
          </span>
          {member && <Badge variant="strong">{member.displayName}</Badge>}
        </div>
        <Button variant="ghost" size="iconSm" onClick={onClose} aria-label={t.common.close}>
          <X className="h-4 w-4" strokeWidth={1.6} />
        </Button>
      </div>

      {/* Headline balance */}
      <div className="border-b border-gray-6 bg-card px-4 py-3">
        <div className="flex items-baseline justify-between">
          <span className="text-xs font-medium text-gray-11">{t.aa.finalBalance}</span>
          <AnimatedMoney
            value={
              finalBalance > 0
                ? formatMoney(finalBalance, { showSign: true })
                : formatMoney(finalBalance)
            }
            className={cn(
              'text-title font-semibold',
              finalBalance > 0
                ? 'text-jade-11'
                : finalBalance < 0
                  ? 'text-crimson-11'
                  : 'text-gray-12',
            )}
            data-testid="trace-final-balance"
          />
        </div>
      </div>

      {/* Chronological trace list */}
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="p-4 text-xs text-gray-11">{t.common.loading}</div>
        ) : !trace || trace.items.length === 0 ? (
          <div className="p-6 text-center text-xs text-gray-11">{t.aa.noTraceItems}</div>
        ) : (
          <div className="divide-y divide-gray-6">
            {trace.items.map((item, idx) => {
              const isSettlement =
                item.kind === 'settlement_paid' || item.kind === 'settlement_received';
              const label =
                item.title || item.note || (isSettlement ? t.aa.settlementHistory : t.aa.splitBills);

              return (
                <div key={`${item.id}-${idx}`} className="px-4 py-2.5 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {isSettlement ? (
                        <ArrowRightLeft
                          className="h-3.5 w-3.5 shrink-0 text-gray-11"
                          strokeWidth={1.6}
                        />
                      ) : (
                        <ReceiptText
                          className="h-3.5 w-3.5 shrink-0 text-gray-11"
                          strokeWidth={1.6}
                        />
                      )}
                      <span className="truncate text-base font-medium text-gray-12">{label}</span>
                      {item.remainderCents > 0 && (
                        <Badge variant="amber">+{formatMoney(item.remainderCents)}</Badge>
                      )}
                    </div>
                    <span
                      className={cn(
                        'money-num shrink-0 text-base font-semibold',
                        item.deltaCents > 0
                          ? 'text-jade-11'
                          : item.deltaCents < 0
                            ? 'text-crimson-11'
                            : 'text-gray-11',
                      )}
                    >
                      {formatMoney(item.deltaCents, { showSign: true })}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs text-gray-11">
                    <div className="flex items-center gap-2 money-num">
                      <span>{formatShortDate(item.occurredAt)}</span>
                      {!isSettlement && (
                        <>
                          <span>
                            {item.kind === 'split_income' ? t.aa.receivedLabel : t.aa.paidLabel}{' '}
                            {formatMoney(item.paidOrReceivedCents)}
                          </span>
                          <span>
                            {item.kind === 'split_income' ? t.aa.entitledLabel : t.aa.owedLabel}{' '}
                            {formatMoney(item.shareCents)}
                          </span>
                        </>
                      )}
                    </div>
                    <span className="money-num text-gray-11">
                      {t.aa.runningBalance}{' '}
                      <strong className="font-medium text-gray-12">
                        {item.runningBalanceCents > 0
                          ? formatMoney(item.runningBalanceCents, { showSign: true })
                          : formatMoney(item.runningBalanceCents)}
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
