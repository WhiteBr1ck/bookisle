import * as React from 'react';
import {
  Check,
  Copy,
  GripVertical,
  Link2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { api } from '../lib/api';
import { formatDateTime, getInitials } from '../lib/format';
import type { AuditLogDTO, Ledger, LedgerInvite, LedgerMember, MemberRole } from '../lib/types';
import { cn } from '../lib/utils';
import { formatTemplate, useT } from '../i18n';
import { useAuthStore } from '../store/useAuthStore';
import { useLedgerStore } from '../store/useLedgerStore';
import { applyCustomOrder, useUiStore, type CollaborationSubPage } from '../store/useUiStore';
import { Panel, PanelBody, PanelHeader } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Dialog, DialogContent, DialogHeader } from '../components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { SmoothCollapse, TextSwap } from '../components/ui/transitions';
import { PanelRowsSkeleton } from '../components/ui/skeleton';

const ROLES: MemberRole[] = ['owner', 'admin', 'editor', 'viewer'];

function SortableLedgerItem({
  ledger,
  active,
  typeLabel,
  roleLabel,
  onSelect,
}: {
  ledger: Ledger;
  active: boolean;
  typeLabel: string;
  roleLabel: string;
  onSelect: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: ledger.id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'flex items-center justify-between gap-2 px-4 py-2.5 transition-colors',
        active && 'bg-well',
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="cursor-grab text-gray-9 hover:text-gray-11 active:cursor-grabbing"
          aria-label="Drag"
        >
          <GripVertical className="h-4 w-4" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={onSelect}
          className="flex min-w-0 items-center gap-2 text-left"
        >
          <span
            className={cn(
              'truncate text-base',
              active ? 'font-semibold text-gray-12' : 'font-medium text-gray-12',
            )}
          >
            {ledger.name}
          </span>
          <Badge variant="neutral">{typeLabel}</Badge>
          <Badge variant="neutral">{roleLabel}</Badge>
        </button>
      </div>
      {active && <Check className="h-4 w-4 shrink-0 text-gray-12" strokeWidth={1.75} />}
    </div>
  );
}

export function CollaborationView() {
  const { t } = useT();
  const user = useAuthStore((s) => s.user);
  const ledgers = useLedgerStore((s) => s.ledgers);
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const loadingLedger = useLedgerStore((s) => s.loadingLedger);
  const members = useLedgerStore((s) => s.members);
  const selectLedger = useLedgerStore((s) => s.selectLedger);
  const loadLedgers = useLedgerStore((s) => s.loadLedgers);
  const refreshLedgerMeta = useLedgerStore((s) => s.refreshLedgerMeta);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const revision = useLedgerStore((s) => s.revision);

  const collabSubPage = useUiStore((s) => s.domainSubPages.collaboration);
  const navigate = useUiStore((s) => s.navigate);
  const ledgerOrder = useUiStore((s) => s.ledgerOrder);
  const setLedgerOrder = useUiStore((s) => s.setLedgerOrder);
  const setCreateLedgerOpen = useUiStore((s) => s.setCreateLedgerOpen);
  const pushToast = useUiStore((s) => s.pushToast);

  const [virtualName, setVirtualName] = React.useState('');
  const [inviteRole, setInviteRole] = React.useState<MemberRole>('editor');
  const [targetVirtualId, setTargetVirtualId] = React.useState<string>('__new__');
  const [latestInvite, setLatestInvite] = React.useState<LedgerInvite | null>(null);
  const [copiedCode, setCopiedCode] = React.useState(false);
  const [joinCode, setJoinCode] = React.useState('');
  const [auditLogs, setAuditLogs] = React.useState<AuditLogDTO[]>([]);
  const [loadingAudit, setLoadingAudit] = React.useState(true);
  const [busy, setBusy] = React.useState(false);

  // Inline rename offline member state
  const [editingMemberId, setEditingMemberId] = React.useState<string | null>(null);
  const [editingName, setEditingName] = React.useState('');
  const [renamingBusy, setRenamingBusy] = React.useState(false);

  // Remove member frosted confirmation dialog state
  const [removeTarget, setRemoveTarget] = React.useState<LedgerMember | null>(null);
  const [removingBusy, setRemovingBusy] = React.useState(false);
  const [removeError, setRemoveError] = React.useState<string | null>(null);
  const [removeShakeKey, setRemoveShakeKey] = React.useState(0);

  const activeLedger = ledgers.find((l) => l.id === activeLedgerId);
  const myMember = members.find((m) => m.userId && m.userId === user?.id);
  const myRole: MemberRole = myMember?.role ?? activeLedger?.myRole ?? 'owner';
  const canAdmin = myRole === 'owner' || myRole === 'admin';
  const isOwner = myRole === 'owner';

  const orderedLedgers = React.useMemo(
    () => applyCustomOrder(ledgers, ledgerOrder),
    [ledgers, ledgerOrder],
  );
  const virtualMembers = React.useMemo(() => members.filter((m) => m.isVirtual), [members]);

  React.useEffect(() => {
    if (!activeLedgerId) return;
    let cancelled = false;
    setLoadingAudit(true);
    api
      .listAuditLogs(activeLedgerId, 60)
      .then((logs) => {
        if (!cancelled) {
          setAuditLogs(logs);
          setLoadingAudit(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingAudit(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeLedgerId, revision]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = orderedLedgers.findIndex((l) => l.id === active.id);
    const newIndex = orderedLedgers.findIndex((l) => l.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const next = arrayMove(orderedLedgers, oldIndex, newIndex);
    setLedgerOrder(next.map((l) => l.id));
  };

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
      pushToast(t.ledger.addVirtualMember, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (memberId: string, role: MemberRole) => {
    if (!activeLedgerId) return;
    try {
      await api.updateMemberRole(activeLedgerId, memberId, role);
      await refreshLedgerMeta();
      bumpRevision();
      pushToast(t.common.save, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    }
  };

  const canManageMember = (m: LedgerMember): boolean =>
    (isOwner && m.role !== 'owner') ||
    (myRole === 'admin' && (m.role === 'editor' || m.role === 'viewer'));

  const startRenameMember = (m: LedgerMember) => {
    setEditingMemberId(m.id);
    setEditingName(m.displayName);
  };

  const cancelRenameMember = () => {
    setEditingMemberId(null);
    setEditingName('');
  };

  const submitRenameMember = async (memberId: string) => {
    if (!activeLedgerId) return;
    const trimmed = editingName.trim();
    if (!trimmed) return;
    setRenamingBusy(true);
    try {
      await api.updateMember(activeLedgerId, memberId, { displayName: trimmed });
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

  const openRemoveDialog = (m: LedgerMember) => {
    setRemoveTarget(m);
    setRemoveError(null);
  };

  const closeRemoveDialog = () => {
    if (removingBusy) return;
    setRemoveTarget(null);
    setRemoveError(null);
  };

  const handleConfirmRemoveMember = async () => {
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
      const invite = await api.createInvite(activeLedgerId, {
        role: inviteRole,
        targetVirtualMemberId: targetVirtualId === '__new__' ? null : targetVirtualId,
      });
      setLatestInvite(invite);
      setCopiedCode(false);
      pushToast(t.ledger.createInvite, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setBusy(true);
    try {
      const res = await api.joinInvite(joinCode.trim());
      setJoinCode('');
      await loadLedgers(res.ledger?.id);
      pushToast(t.ledger.joinLedger, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Invalid code', 'crimson');
    } finally {
      setBusy(false);
    }
  };

  const copyTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyInvite = async () => {
    if (!latestInvite?.code) return;
    const text = latestInvite.code;
    let ok = false;

    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }

    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.top = '0';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch {
        ok = false;
      }
    }

    if (ok) {
      setCopiedCode(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedCode(false), 1800);
      pushToast(t.common.copied, 'jade');
    } else {
      pushToast(text, 'neutral');
    }
  };

  const handleDeleteLedger = async () => {
    if (!activeLedgerId || ledgers.length <= 1) return;
    if (!window.confirm(t.ledger.confirmDeleteLedger)) return;
    try {
      await api.deleteLedger(activeLedgerId);
      await loadLedgers();
      pushToast(t.common.delete, 'neutral');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    }
  };

  const mobileSubPages: Array<{ id: CollaborationSubPage; label: string }> = [
    { id: 'members', label: t.nav.subPages.members },
    { id: 'invites', label: t.nav.subPages.invites },
    { id: 'audit', label: t.nav.subPages.audit },
  ];

  return (
    <div className="space-y-4">
      {/* Mobile-only sub-page pill bar (Desktop uses Tier-2 sidebar directly with zero duplication) */}
      <div className="flex items-center gap-1.5 overflow-x-auto overflow-y-hidden pb-0.5 md:hidden">
        {mobileSubPages.map((item) => {
          const active = collabSubPage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate('collaboration', item.id)}
              className={cn(
                't-btn shrink-0 rounded-[7px] border px-2.5 py-1 text-xs font-medium',
                active
                  ? 'border-gray-12 bg-gray-12 text-gray-1'
                  : 'border-gray-6 bg-card text-gray-11 hover:text-gray-12',
              )}
              data-testid={`mobile-collab-tab-${item.id}`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Sub-page 1: Members & Permissions + Ledger Management */}
      {collabSubPage === 'members' &&
        (loadingLedger && members.length === 0 ? (
          <PanelRowsSkeleton rows={4} />
        ) : (
          <div className="space-y-4">
          <Panel className="overflow-hidden">
            <PanelHeader>
              <span className="text-base font-semibold text-gray-12">
                {t.nav.subPages.members} ({members.length})
              </span>
            </PanelHeader>

            <div className="divide-y divide-gray-6">
              {members.map((m) => {
                const manageable = canManageMember(m);
                const isEditing = editingMemberId === m.id;
                const assignableRoles = ROLES.filter(
                  (r) => r !== 'owner' && (isOwner || r !== 'admin'),
                );
                return (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                    data-testid={`member-row-${m.id}`}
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
                                cancelRenameMember();
                              }
                            }}
                            className="h-7 min-w-0 max-w-[180px] flex-1 text-xs"
                            autoFocus
                            disabled={renamingBusy}
                            data-testid={`rename-member-input-${m.id}`}
                          />
                          <Button
                            variant="primary"
                            size="iconSm"
                            type="submit"
                            disabled={renamingBusy || !editingName.trim()}
                            aria-label={t.common.save}
                            data-testid={`rename-member-confirm-${m.id}`}
                          >
                            <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="iconSm"
                            type="button"
                            onClick={cancelRenameMember}
                            disabled={renamingBusy}
                            aria-label={t.common.cancel}
                            data-testid={`rename-member-cancel-${m.id}`}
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
                      {manageable ? (
                        <>
                          {m.isVirtual && !isEditing && (
                            <Button
                              variant="ghost"
                              size="iconSm"
                              onClick={() => startRenameMember(m)}
                              title={t.ledger.renameMember}
                              aria-label={t.ledger.renameMember}
                              className="text-gray-10 hover:text-gray-12"
                              data-testid={`rename-member-${m.id}`}
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} />
                            </Button>
                          )}
                          <Select
                            value={m.role}
                            onValueChange={(r) => void handleRoleChange(m.id, r as MemberRole)}
                          >
                            <SelectTrigger className="h-7 w-[84px] text-xs sm:w-[96px]">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {assignableRoles.map((r) => (
                                <SelectItem key={r} value={r}>
                                  {t.ledger.roles[r]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button
                            variant="ghost"
                            size="iconSm"
                            onClick={() => openRemoveDialog(m)}
                            title={t.ledger.removeMember}
                            aria-label={t.ledger.removeMember}
                            className="text-gray-10 hover:text-crimson-11"
                            data-testid={`remove-member-${m.id}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                          </Button>
                        </>
                      ) : (
                        <Badge variant="strong">{t.ledger.roles[m.role] ?? m.role}</Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {canAdmin && (
              <form
                onSubmit={handleAddVirtual}
                className="flex items-center gap-2 border-t border-gray-6 bg-rail px-4 py-2.5"
              >
                <Input
                  value={virtualName}
                  onChange={(e) => setVirtualName(e.target.value)}
                  placeholder={t.ledger.memberNamePlaceholder}
                  className="h-7 flex-1 text-xs"
                  data-testid="add-virtual-member-input"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  type="submit"
                  disabled={busy || !virtualName.trim()}
                  data-testid="add-virtual-member-btn"
                >
                  <UserPlus className="h-3.5 w-3.5" strokeWidth={1.6} />
                  {t.ledger.addVirtualMember}
                </Button>
              </form>
            )}
          </Panel>

          {/* Ledgers list with DnD reorder + demo / create / delete */}
          <Panel className="overflow-hidden">
            <PanelHeader>
              <span className="text-base font-semibold text-gray-12">{t.ledger.switchLedger}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleCreateDemo}
                  disabled={busy}
                  data-testid="collab-demo-btn"
                >
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.6} />
                  {t.ledger.demoLedger}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setCreateLedgerOpen(true)}
                  data-testid="collab-create-ledger-btn"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.6} />
                  {t.ledger.createLedger}
                </Button>
              </div>
            </PanelHeader>

            <div className="divide-y divide-gray-6">
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <SortableContext
                  items={orderedLedgers.map((l) => l.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {orderedLedgers.map((ledger) => {
                    const role = ledger.myRole ?? 'owner';
                    return (
                      <SortableLedgerItem
                        key={ledger.id}
                        ledger={ledger}
                        active={ledger.id === activeLedgerId}
                        typeLabel={t.ledger.types[ledger.type] ?? ledger.type}
                        roleLabel={t.ledger.roles[role] ?? role}
                        onSelect={() => void selectLedger(ledger.id)}
                      />
                    );
                  })}
                </SortableContext>
              </DndContext>
            </div>

            {isOwner && ledgers.length > 1 && (
              <div className="flex items-center justify-end border-t border-gray-6 bg-rail px-4 py-2.5">
                <Button variant="destructiveSoft" size="sm" onClick={handleDeleteLedger}>
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                  {t.ledger.deleteLedger}
                </Button>
              </div>
            )}
          </Panel>
        </div>
        ))}

      {/* Sub-page 2: Invites & Join Ledger */}
      {collabSubPage === 'invites' && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {/* Invite Generator with TextSwap copy feedback */}
          <Panel>
            <PanelHeader>
              <span className="text-base font-semibold text-gray-12">{t.ledger.createInvite}</span>
            </PanelHeader>
            <PanelBody className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-11">{t.common.role}</label>
                  <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as MemberRole)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(['admin', 'editor', 'viewer'] as MemberRole[]).map((r) => (
                        <SelectItem key={r} value={r}>
                          {t.ledger.roles[r]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-11">
                    {t.ledger.linkVirtualMember}
                  </label>
                  <Select value={targetVirtualId} onValueChange={setTargetVirtualId}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__new__">{t.ledger.noLinkVirtual}</SelectItem>
                      {virtualMembers.map((vm) => (
                        <SelectItem key={vm.id} value={vm.id}>
                          {vm.displayName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <Button
                variant="primary"
                onClick={handleGenerateInvite}
                disabled={!canAdmin || busy}
                data-testid="generate-invite-btn"
              >
                <Link2 className="h-4 w-4" strokeWidth={1.6} />
                {t.ledger.createInvite}
              </Button>

              <SmoothCollapse open={Boolean(latestInvite)}>
                {latestInvite && (
                  <div className="flex items-center justify-between gap-2 rounded-[6px] border border-gray-6 bg-well px-3 py-2">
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
            </PanelBody>
          </Panel>

          {/* Join Ledger by Invite Code */}
          <Panel>
            <PanelHeader>
              <span className="text-base font-semibold text-gray-12">{t.ledger.joinLedger}</span>
            </PanelHeader>
            <PanelBody>
              <form onSubmit={handleJoinCode} className="flex flex-wrap items-center gap-2">
                <Input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder={t.ledger.inviteCodePlaceholder}
                  className="min-w-[200px] flex-1"
                  data-testid="join-invite-input"
                />
                <Button
                  variant="primary"
                  size="md"
                  type="submit"
                  disabled={busy || !joinCode.trim()}
                  data-testid="join-invite-btn"
                >
                  {t.ledger.join}
                </Button>
              </form>
            </PanelBody>
          </Panel>
        </div>
      )}

      {/* Sub-page 3: Operation Audit Log */}
      {collabSubPage === 'audit' &&
        (loadingAudit && auditLogs.length === 0 ? (
          <PanelRowsSkeleton rows={6} />
        ) : (
          <Panel className="overflow-hidden">
            <PanelHeader>
              <span className="text-base font-semibold text-gray-12">{t.ledger.auditLog}</span>
              <span className="money-num text-xs text-gray-11">{auditLogs.length}</span>
            </PanelHeader>
            {auditLogs.length === 0 ? (
              <PanelBody className="py-6 text-center text-xs text-gray-11">
                {t.ledger.noAuditLogs}
              </PanelBody>
            ) : (
              <div className="divide-y divide-gray-6" data-testid="audit-log-list">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Badge variant="neutral">{log.actorName || log.action}</Badge>
                      <span className="truncate text-base text-gray-12">{log.summary}</span>
                    </div>
                    <span className="money-num shrink-0 text-xs text-gray-11">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        ))}

      {/* Frosted Confirmation Dialog for Removing Member */}
      <Dialog open={Boolean(removeTarget)} onOpenChange={(o) => !o && closeRemoveDialog()}>
        <DialogContent size="sm" data-testid="remove-member-dialog">
          <DialogHeader title={t.ledger.confirmRemoveMemberTitle} onClose={closeRemoveDialog} />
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
                data-testid="remove-member-error"
              >
                {removeError}
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-gray-6 pt-3">
              <Button variant="secondary" onClick={closeRemoveDialog} disabled={removingBusy}>
                {t.common.cancel}
              </Button>
              <Button
                variant="destructiveSoft"
                onClick={() => void handleConfirmRemoveMember()}
                disabled={removingBusy}
                data-testid="confirm-remove-member-btn"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                <TextSwap textKey={removingBusy ? 'removing' : 'remove'}>
                  {removingBusy ? t.common.loading : t.ledger.removeMember}
                </TextSwap>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
