import * as React from 'react';
import { ArrowRight } from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, formatMoneyPlain, parseYuanStringToCents, todayISO } from '../lib/format';
import { useT } from '../i18n';
import { useLedgerStore } from '../store/useLedgerStore';
import { useUiStore } from '../store/useUiStore';
import { Dialog, DialogContent, DialogHeader } from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { DatePicker } from './ui/date-picker';
import { TextSwap } from './ui/transitions';

export function SettlementModal() {
  const { t } = useT();
  const target = useUiStore((s) => s.settlementTarget);
  const close = useUiStore((s) => s.closeSettlementModal);
  const pushToast = useUiStore((s) => s.pushToast);
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const members = useLedgerStore((s) => s.members);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);

  const [amountInput, setAmountInput] = React.useState('');
  const [settledAt, setSettledAt] = React.useState(todayISO());
  const [note, setNote] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [shakeKey, setShakeKey] = React.useState(0);

  React.useEffect(() => {
    if (!target) return;
    setAmountInput(
      target.partial
        ? formatMoneyPlain(Math.max(1, Math.floor(target.suggestedAmountCents / 2)))
        : formatMoneyPlain(target.suggestedAmountCents),
    );
    setSettledAt(todayISO());
    setNote('');
    setErrorMsg(null);
  }, [target]);

  if (!target) return null;

  const fromName = members.find((m) => m.id === target.fromMemberId)?.displayName ?? target.fromMemberId;
  const toName = members.find((m) => m.id === target.toMemberId)?.displayName ?? target.toMemberId;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLedgerId) return;
    const cents = parseYuanStringToCents(amountInput);
    if (!cents || cents <= 0) {
      setErrorMsg(t.common.amount);
      setShakeKey((k) => k + 1);
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await api.createSettlement(activeLedgerId, {
        fromMemberId: target.fromMemberId,
        toMemberId: target.toMemberId,
        amountCents: cents,
        settledAt,
        note: note.trim(),
      });
      bumpRevision();
      pushToast(`${fromName} -> ${toName} ${formatMoney(cents)}`, 'jade');
      close();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Settlement failed');
      setShakeKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && close()}>
      <DialogContent size="sm">
        <DialogHeader title={t.aa.settleTitle} onClose={close} />
        <form onSubmit={handleSubmit} className="space-y-4 p-4">
          <div className="flex items-center justify-between rounded-[6px] border border-gray-6 bg-well px-3 py-2.5">
            <span className="text-base font-medium text-gray-12">{fromName}</span>
            <ArrowRight className="h-4 w-4 text-gray-11" strokeWidth={1.6} />
            <span className="text-base font-medium text-gray-12">{toName}</span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-gray-11">{t.aa.settleAmount}</label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setAmountInput(
                      formatMoneyPlain(Math.max(1, Math.floor(target.suggestedAmountCents / 2))),
                    )
                  }
                  className="t-btn rounded-[4px] border border-gray-6 bg-well px-1.5 py-0.5 text-xs text-gray-11 hover:bg-gray-4 hover:text-gray-12"
                >
                  50%
                </button>
                <button
                  type="button"
                  onClick={() => setAmountInput(formatMoneyPlain(target.suggestedAmountCents))}
                  className="t-btn rounded-[4px] border border-gray-6 bg-well px-1.5 py-0.5 text-xs text-gray-11 hover:bg-gray-4 hover:text-gray-12"
                >
                  {t.aa.fullSettle}
                </button>
              </div>
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-base text-gray-11">
                ¥
              </span>
              <Input
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                inputMode="decimal"
                className="money-num pl-7 text-right font-semibold"
                data-testid="settle-amount-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-11">{t.aa.settledAt}</label>
              <DatePicker
                value={settledAt}
                onChange={setSettledAt}
                aria-label={t.aa.settledAt}
                data-testid="settle-date-input"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-11">{t.common.note}</label>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.common.note} />
            </div>
          </div>

          {errorMsg && (
            <div
              key={shakeKey}
              className="t-shake rounded-[6px] border border-gray-7 bg-well px-2.5 py-1.5 text-xs text-crimson-11"
            >
              {errorMsg}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={close} disabled={submitting}>
              {t.common.cancel}
            </Button>
            <Button variant="primary" type="submit" disabled={submitting} data-testid="settle-confirm-btn">
              <TextSwap textKey={submitting ? 'submitting' : 'confirm'}>
                {submitting ? t.common.loading : t.common.confirm}
              </TextSwap>
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
