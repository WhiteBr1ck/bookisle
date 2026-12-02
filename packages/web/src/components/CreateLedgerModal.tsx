import * as React from 'react';
import { Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import type { LedgerType } from '../lib/types';
import { useT } from '../i18n';
import { useLedgerStore } from '../store/useLedgerStore';
import { useUiStore } from '../store/useUiStore';
import { Dialog, DialogContent, DialogHeader } from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { SegmentedControl } from './ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { CardResize } from './ui/transitions';

const LEDGER_TYPES: LedgerType[] = ['personal', 'family', 'couple', 'travel', 'team', 'custom'];

export function CreateLedgerModal() {
  const { t } = useT();
  const open = useUiStore((s) => s.createLedgerOpen);
  const setOpen = useUiStore((s) => s.setCreateLedgerOpen);
  const pushToast = useUiStore((s) => s.pushToast);
  const loadLedgers = useLedgerStore((s) => s.loadLedgers);

  const [mode, setMode] = React.useState<'create' | 'join'>('create');
  const [name, setName] = React.useState('');
  const [type, setType] = React.useState<LedgerType>('travel');
  const [inviteCode, setInviteCode] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [shakeKey, setShakeKey] = React.useState(0);

  React.useEffect(() => {
    if (open) {
      setErrorMsg(null);
      setName('');
      setInviteCode('');
    }
  }, [open]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const ledger = await api.createLedger({ name: name.trim(), type, currency: 'CNY' });
      await loadLedgers(ledger.id);
      pushToast(ledger.name, 'jade');
      setOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed');
      setShakeKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCode.trim()) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await api.joinInvite(inviteCode.trim());
      await loadLedgers(res.ledger?.id);
      pushToast(t.ledger.joinLedger, 'jade');
      setOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid code');
      setShakeKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateDemo = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const ledger = await api.createDemoLedger();
      await loadLedgers(ledger.id);
      pushToast(ledger.name, 'jade');
      setOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed');
      setShakeKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="sm">
        <DialogHeader
          title={mode === 'create' ? t.ledger.createLedger : t.ledger.joinLedger}
          onClose={() => setOpen(false)}
        />
        <div className="space-y-4 p-4">
          <SegmentedControl
            value={mode}
            onChange={(m) => {
              setMode(m);
              setErrorMsg(null);
            }}
            layoutId="ledger-modal-seg"
            className="w-full"
            options={[
              { value: 'create', label: t.ledger.createLedger },
              { value: 'join', label: t.ledger.joinLedger },
            ]}
          />

          <CardResize>
            {mode === 'create' ? (
              <form onSubmit={handleCreate} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-11">{t.ledger.ledgerName}</label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t.ledger.ledgerName}
                    autoFocus
                    data-testid="create-ledger-name"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-11">{t.ledger.ledgerType}</label>
                  <Select value={type} onValueChange={(v) => setType(v as LedgerType)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LEDGER_TYPES.map((lt) => (
                        <SelectItem key={lt} value={lt}>
                          {t.ledger.types[lt]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {errorMsg && (
                  <div
                    key={shakeKey}
                    className="t-shake rounded-[6px] border border-gray-7 bg-well px-2.5 py-1.5 text-xs text-crimson-11"
                  >
                    {errorMsg}
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleCreateDemo}
                    disabled={submitting}
                    data-testid="create-demo-ledger-btn"
                  >
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={1.6} />
                    {t.ledger.demoLedger}
                  </Button>
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" onClick={() => setOpen(false)} disabled={submitting}>
                      {t.common.cancel}
                    </Button>
                    <Button variant="primary" type="submit" disabled={submitting || !name.trim()}>
                      {t.common.create}
                    </Button>
                  </div>
                </div>
              </form>
            ) : (
              <form onSubmit={handleJoin} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-11">{t.ledger.inviteCode}</label>
                  <Input
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder={t.ledger.inviteCodePlaceholder}
                    autoFocus
                  />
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
                  <Button variant="secondary" onClick={() => setOpen(false)} disabled={submitting}>
                    {t.common.cancel}
                  </Button>
                  <Button variant="primary" type="submit" disabled={submitting || !inviteCode.trim()}>
                    {t.ledger.join}
                  </Button>
                </div>
              </form>
            )}
          </CardResize>
        </div>
      </DialogContent>
    </Dialog>
  );
}
