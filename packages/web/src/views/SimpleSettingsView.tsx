import * as React from 'react';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  Link2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { copyToClipboard } from '../lib/clipboard';
import { getInitials } from '../lib/format';
import type { LedgerInvite, LedgerMember, MemberRole } from '../lib/types';
import { cn } from '../lib/utils';
import { formatTemplate, useT } from '../i18n';
import { useAuthStore } from '../store/useAuthStore';
import { useLedgerStore } from '../store/useLedgerStore';
import { useUiStore } from '../store/useUiStore';
import { Panel, PanelBody, PanelHeader } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Switch } from '../components/ui/switch';
import { SegmentedControl } from '../components/ui/tabs';
import { Dialog, DialogContent, DialogHeader } from '../components/ui/dialog';
import { SmoothCollapse, TextSwap } from '../components/ui/transitions';
import { LanguageMenu } from '../components/PreferenceMenus';
import { SettingsAiSection } from '../components/SettingsAiSection';

/**
 * Simple Mode — Everyday Essentials Settings (`设置`).
 * Calm stacked cards: Interface Mode, Ledgers & Members, Appearance & Prefs,
 * AI Integration, and Data Export.
 */
export function SimpleSettingsView() {
  const { t } = useT();
  const user = useAuthStore((s) => s.user);
  const ledgers = useLedgerStore((s) => s.ledgers);
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const members = useLedgerStore((s) => s.members);
  const selectLedger = useLedgerStore((s) => s.selectLedger);
  const loadLedgers = useLedgerStore((s) => s.loadLedgers);
  const refreshLedgerMeta = useLedgerStore((s) => s.refreshLedgerMeta);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);

  const interfaceMode = useUiStore((s) => s.interfaceMode);
  const setInterfaceMode = useUiStore((s) => s.setInterfaceMode);
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const autoExpandAAInMultiMember = useUiStore((s) => s.autoExpandAAInMultiMember);
  const setAutoExpandAAInMultiMember = useUiStore((s) => s.setAutoExpandAAInMultiMember);
  const setCreateLedgerOpen = useUiStore((s) => s.setCreateLedgerOpen);
  const setExportModalOpen = useUiStore((s) => s.setExportModalOpen);
  const pushToast = useUiStore((s) => s.pushToast);

  const [virtualName, setVirtualName] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [latestInvite, setLatestInvite] = React.useState<LedgerInvite | null>(null);
  const [copiedCode, setCopiedCode] = React.useState(false);

  const [editingMemberId, setEditingMemberId] = React.useState<string | null>(null);
  const [editingName, setEditingName] = React.useState('');
  const [renamingBusy, setRenamingBusy] = React.useState(false);

  const [removeTarget, setRemoveTarget] = React.useState<LedgerMember | null>(null);
  const [removingBusy, setRemovingBusy] = React.useState(false);
  const [removeError, setRemoveError] = React.useState<string | null>(null);
  const [removeShakeKey, setRemoveShakeKey] = React.useState(0);

  const activeLedger = ledgers.find((l) => l.id === activeLedgerId);
  const myMember = members.find((m) => m.userId && m.userId === user?.id);
  const myRole: MemberRole = myMember?.role ?? activeLedger?.myRole ?? 'owner';
  const canAdmin = myRole === 'owner' || myRole === 'admin';
  const isOwner = myRole === 'owner';

  const canManageMember = (m: LedgerMember): boolean =>
    (isOwner && m.role !== 'owner') ||
    (myRole === 'admin' && (m.role === 'editor' || m.role === 'viewer'));

  const handleCreateDemo = async () => {
    setBusy(true);
    try {
      const ledger = await api.createDemoLedger();
      await loadLedgers(ledger.id);
      pushToast(ledger.name, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    } finally {
      setBusy(false);
    }
  };

  const handleAddVirtual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLedgerId || !virtualName.trim()) return;
    setBusy(true);
    try {
      await api.addVirtualMember(activeLedgerId, { displayName: virtualName.trim(), role: 'editor' });
      setVirtualName('');
      await refreshLedgerMeta();
      bumpRevision();
      pushToast(t.ledger.addVirtualMember, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    } finally {
      setBusy(false);
    }
  };

  const submitRenameMember = async (memberId: string) => {
    if (!activeLedgerId || !editingName.trim()) return;
    setRenamingBusy(true);
    try {
      await api.updateMember(activeLedgerId, memberId, { displayName: editingName.trim() });
      setEditingMemberId(null);
      setEditingName('');
      await refreshLedgerMeta();
      bumpRevision();
      pushToast(t.ledger.memberRenamed, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    } finally {
      setRenamingBusy(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!activeLedgerId || !removeTarget) return;
    setRemovingBusy(true);
    setRemoveError(null);
    try {
      await api.deleteMember(activeLedgerId, removeTarget.id);
      setRemoveTarget(null);
      await refreshLedgerMeta();
      bumpRevision();
      pushToast(t.ledger.memberRemoved, 'jade');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed';
      setRemoveError(msg);
      setRemoveShakeKey((k) => k + 1);
      pushToast(msg, 'crimson');
    } finally {
      setRemovingBusy(false);
    }
  };

  const handleGenerateInvite = async () => {
    if (!activeLedgerId) return;
    setBusy(true);
    try {
      const invite = await api.createInvite(activeLedgerId, { role: 'editor' });
      setLatestInvite(invite);
      setCopiedCode(false);
      pushToast(t.ledger.createInvite, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!latestInvite?.code) return;
    const ok = await copyToClipboard(latestInvite.code);
    if (ok) {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
      pushToast(t.common.copied, 'jade');
    }
  };

  const handleExport = async (format: 'json' | 'csv') => {
    if (!activeLedgerId) return;
    try {
      await api.downloadExport(activeLedgerId, format, activeLedger?.name ?? 'ledger');
      pushToast(format.toUpperCase(), 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Export failed', 'crimson');
    }
  };

  return (
    <div className="space-y-4" data-testid="simple-settings-view">
      {/* 1. Interface Mode */}
      <Panel>
        <PanelBody className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
          <span className="text-base font-semibold text-gray-12">{t.interfaceMode.title}</span>
          <SegmentedControl
            value={interfaceMode}
            onChange={setInterfaceMode}
            layoutId="simple-settings-mode-seg"
            options={[
              { value: 'simple', label: t.interfaceMode.simple },
              { value: 'full', label: t.interfaceMode.full },
            ]}
          />
        </PanelBody>
      </Panel>

      {/* 2. Ledgers & Members */}
      <Panel className="overflow-hidden">
        <PanelHeader>
          <span className="text-base font-semibold text-gray-12">
            {t.interfaceMode.ledgerAndMembers}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick={handleCreateDemo} disabled={busy}>
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span>{t.ledger.demoLedger}</span>
            </Button>
            <Button variant="primary" size="sm" onClick={() => setCreateLedgerOpen(true)}>
              <Plus className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span>{t.ledger.createLedger}</span>
            </Button>
          </div>
        </PanelHeader>

        {/* Quick ledger switcher pills */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-gray-6 bg-rail px-4 py-2.5">
          {ledgers.map((l) => {
            const active = l.id === activeLedgerId;
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => void selectLedger(l.id)}
                className={cn(
                  't-btn rounded-[6px] border px-2.5 py-1 text-xs font-medium',
                  active
                    ? 'border-gray-12 bg-gray-12 text-gray-1'
                    : 'border-gray-6 bg-card text-gray-12 hover:bg-well',
                )}
              >
                {l.name}
              </button>
            );
          })}
        </div>

        {/* Member list */}
        <div className="divide-y divide-gray-6">
          {members.map((m) => {
            const manageable = canManageMember(m);
            const isEditing = editingMemberId === m.id;
            return (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="t-avatar-item flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-gray-6 bg-well text-xs font-medium text-gray-12">
                    {getInitials(isEditing ? editingName || m.displayName : m.displayName)}
                  </span>
                  {isEditing ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submitRenameMember(m.id);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-1"
                    >
                      <Input
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingMemberId(null);
                          }
                        }}
                        className="h-7 min-w-0 max-w-[180px] flex-1 text-xs"
                        autoFocus
                        disabled={renamingBusy}
                      />
                      <Button variant="primary" size="iconSm" type="submit" disabled={renamingBusy}>
                        <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="iconSm"
                        type="button"
                        onClick={() => setEditingMemberId(null)}
                      >
                        <X className="h-3.5 w-3.5" strokeWidth={1.6} />
                      </Button>
                    </form>
                  ) : (
                    <>
                      <span className="truncate text-base font-medium text-gray-12">
                        {m.displayName}
                      </span>
                      <Badge variant={m.isVirtual ? 'neutral' : 'strong'} className="shrink-0">
                        {m.isVirtual ? t.ledger.virtualMember : t.ledger.linkedMember}
                      </Badge>
                    </>
                  )}
                </div>

                <div className="ml-auto flex shrink-0 items-center gap-1">
                  {manageable && m.isVirtual && !isEditing && (
                    <Button
                      variant="ghost"
                      size="iconSm"
                      onClick={() => {
                        setEditingMemberId(m.id);
                        setEditingName(m.displayName);
                      }}
                      aria-label={t.ledger.renameMember}
                    >
                      <Pencil className="h-3.5 w-3.5 text-gray-10 hover:text-gray-12" strokeWidth={1.5} />
                    </Button>
                  )}
                  <Badge variant="neutral">{t.ledger.roles[m.role] ?? m.role}</Badge>
                  {manageable && (
                    <Button
                      variant="ghost"
                      size="iconSm"
                      onClick={() => {
                        setRemoveTarget(m);
                        setRemoveError(null);
                      }}
                      aria-label={t.ledger.removeMember}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-gray-10 hover:text-crimson-11" strokeWidth={1.5} />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Add offline member + Quick Invite */}
        {canAdmin && (
          <div className="space-y-2.5 border-t border-gray-6 bg-rail px-4 py-2.5">
            <form onSubmit={handleAddVirtual} className="flex flex-wrap items-center gap-2">
              <Input
                value={virtualName}
                onChange={(e) => setVirtualName(e.target.value)}
                placeholder={t.ledger.memberNamePlaceholder}
                className="h-7 min-w-[140px] flex-1 text-xs"
              />
              <Button variant="secondary" size="sm" type="submit" disabled={busy || !virtualName.trim()}>
                <UserPlus className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span>{t.ledger.addVirtualMember}</span>
              </Button>
              <Button variant="secondary" size="sm" type="button" onClick={handleGenerateInvite} disabled={busy}>
                <Link2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span>{t.ledger.createInvite}</span>
              </Button>
            </form>

            <SmoothCollapse open={Boolean(latestInvite)}>
              {latestInvite && (
                <div className="flex items-center justify-between gap-2 rounded-[6px] border border-gray-6 bg-card px-3 py-1.5">
                  <code className="money-num text-base font-semibold text-gray-12">
                    {latestInvite.code}
                  </code>
                  <Button variant="secondary" size="sm" onClick={handleCopyInvite}>
                    <TextSwap textKey={copiedCode ? 'copied' : 'copy'}>
                      {copiedCode ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-jade-11" strokeWidth={1.75} />
                          <span>{t.common.copied}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" strokeWidth={1.6} />
                          <span>{t.common.copy}</span>
                        </>
                      )}
                    </TextSwap>
                  </Button>
                </div>
              )}
            </SmoothCollapse>
          </div>
        )}
      </Panel>

      {/* 3. Appearance & Preferences */}
      <Panel>
        <PanelHeader>
          <span className="text-base font-semibold text-gray-12">
            {t.interfaceMode.appearanceAndPrefs}
          </span>
        </PanelHeader>
        <PanelBody className="divide-y divide-gray-6 p-0">
          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <span className="text-base font-medium text-gray-12">{t.settings.theme}</span>
            <SegmentedControl
              value={theme}
              onChange={setTheme}
              layoutId="simple-settings-theme-seg"
              options={[
                { value: 'light', label: t.common.light },
                { value: 'dark', label: t.common.dark },
                { value: 'system', label: t.common.system },
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
            <span className="text-base font-medium text-gray-12">{t.common.language}</span>
            <LanguageMenu side="bottom" align="end" size="md" showLabel />
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-3.5">
            <span className="text-base font-medium text-gray-12">{t.settings.autoExpandAA}</span>
            <Switch
              checked={autoExpandAAInMultiMember}
              onCheckedChange={setAutoExpandAAInMultiMember}
            />
          </div>
        </PanelBody>
      </Panel>

      {/* 4. AI Integration (Embedded) */}
      <SettingsAiSection />

      {/* 5. Data Export */}
      <Panel>
        <PanelHeader>
          <span className="text-base font-semibold text-gray-12">{t.settings.export}</span>
        </PanelHeader>
        <PanelBody className="flex flex-wrap items-center gap-2.5">
          <Button variant="primary" onClick={() => setExportModalOpen(true)}>
            <FileSpreadsheet className="h-4 w-4" strokeWidth={1.5} />
            <span>{t.settings.exportExcel}</span>
          </Button>
          <Button variant="secondary" onClick={() => void handleExport('json')}>
            <Download className="h-4 w-4" strokeWidth={1.5} />
            <span>{t.settings.exportJson}</span>
          </Button>
          <Button variant="secondary" onClick={() => void handleExport('csv')}>
            <Download className="h-4 w-4" strokeWidth={1.5} />
            <span>{t.settings.exportCsv}</span>
          </Button>
        </PanelBody>
      </Panel>

      {/* Remove member confirmation dialog */}
      <Dialog
        open={Boolean(removeTarget)}
        onOpenChange={(o) => {
          if (!o && !removingBusy) {
            setRemoveTarget(null);
            setRemoveError(null);
          }
        }}
      >
        <DialogContent size="sm">
          <DialogHeader
            title={t.ledger.confirmRemoveMemberTitle}
            onClose={() => !removingBusy && setRemoveTarget(null)}
          />
          <div className="space-y-4 p-4">
            <p className="text-base text-gray-12">
              {removeTarget
                ? formatTemplate(t.ledger.confirmRemoveMemberBody, {
                    name: removeTarget.displayName,
                  })
                : ''}
            </p>
            {removeError && (
              <div
                key={removeShakeKey}
                className="t-shake rounded-[6px] border border-gray-7 bg-well px-2.5 py-2 text-xs text-crimson-11"
              >
                {removeError}
              </div>
            )}
            <div className="flex justify-end gap-2 border-t border-gray-6 pt-3">
              <Button variant="secondary" onClick={() => setRemoveTarget(null)} disabled={removingBusy}>
                {t.common.cancel}
              </Button>
              <Button
                variant="destructiveSoft"
                onClick={() => void handleConfirmRemove()}
                disabled={removingBusy}
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span>{removingBusy ? t.common.loading : t.ledger.removeMember}</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
