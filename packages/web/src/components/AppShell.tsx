import * as React from 'react';
import {
  CalendarDays,
  Check,
  ChevronsUpDown,
  FileSpreadsheet,
  GripVertical,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Maximize2,
  Minimize2,
  Plus,
  Scale,
  Search,
  Settings,
  User as UserIcon,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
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
import { cn } from '../lib/utils';
import { getInitials } from '../lib/format';
import { useMediaQuery } from '../lib/useMediaQuery';
import type { AASummaryDTO, Ledger } from '../lib/types';
import { formatTemplate, useT } from '../i18n';
import { useAuthStore } from '../store/useAuthStore';
import { useLedgerStore } from '../store/useLedgerStore';
import {
  applyCustomOrder,
  useUiStore,
  type AnySubPage,
  type PrimaryDomain,
  type SimpleTab,
} from '../store/useUiStore';
import { BrandLogo } from './BrandLogo';
import { DuotoneIcon, KubaiIcon, type DuotoneIconName, type KubaiIconName } from './icons/KubaiIcons';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { SegmentedControl } from './ui/tabs';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { Separator } from './ui/separator';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip';
import { Dialog, DialogContent } from './ui/dialog';
import { PanelReveal, SmoothCollapse } from './ui/transitions';
import { LanguageMenu, ThemeMenu } from './PreferenceMenus';
import { TransactionEditorPane } from './TransactionEditorPane';
import { MemberTracePane } from './MemberTracePane';

function SortableLedgerRow({
  ledger,
  active,
  typeLabel,
  onSelect,
}: {
  ledger: Ledger;
  active: boolean;
  typeLabel: string;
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
        'flex items-center gap-1 rounded-[6px] px-1.5 py-1.5 text-base transition-colors',
        active ? 'bg-well text-gray-12' : 'text-gray-12 hover:bg-gray-3',
      )}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        className="cursor-grab p-0.5 text-gray-9 hover:text-gray-11 active:cursor-grabbing"
        aria-label="Drag"
      >
        <GripVertical className="h-3.5 w-3.5" strokeWidth={1.5} />
      </button>
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
      >
        <span className={cn('truncate', active ? 'font-semibold' : 'font-medium')}>
          {ledger.name}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs text-gray-11">
          <span>{typeLabel}</span>
          {active && <Check className="h-3.5 w-3.5 text-gray-12" strokeWidth={1.75} />}
        </span>
      </button>
    </div>
  );
}

function LedgerSwitcher({ compact }: { compact?: boolean }) {
  const { t } = useT();
  const ledgers = useLedgerStore((s) => s.ledgers);
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const selectLedger = useLedgerStore((s) => s.selectLedger);
  const ledgerOrder = useUiStore((s) => s.ledgerOrder);
  const setLedgerOrder = useUiStore((s) => s.setLedgerOrder);
  const setCreateLedgerOpen = useUiStore((s) => s.setCreateLedgerOpen);
  const closeRightPane = useUiStore((s) => s.closeRightPane);
  const [open, setOpen] = React.useState(false);

  const orderedLedgers = React.useMemo(
    () => applyCustomOrder(ledgers, ledgerOrder),
    [ledgers, ledgerOrder],
  );
  const activeLedger = orderedLedgers.find((l) => l.id === activeLedgerId) ?? orderedLedgers[0];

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

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            't-btn flex items-center justify-between gap-2 rounded-[7px] border border-gray-6 bg-card px-2.5 text-left hover:bg-gray-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8',
            compact ? 'h-8 max-w-[165px]' : 'h-8 w-full',
          )}
          data-testid="ledger-switcher-trigger"
        >
          <span className="truncate text-base font-medium text-gray-12">
            {activeLedger?.name ?? t.ledger.switchLedger}
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-gray-11" strokeWidth={1.5} />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[248px]" align="start">
        <div className="max-h-64 overflow-y-auto space-y-0.5">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext
              items={orderedLedgers.map((l) => l.id)}
              strategy={verticalListSortingStrategy}
            >
              {orderedLedgers.map((ledger) => (
                <SortableLedgerRow
                  key={ledger.id}
                  ledger={ledger}
                  active={ledger.id === activeLedgerId}
                  typeLabel={t.ledger.types[ledger.type] ?? ledger.type}
                  onSelect={() => {
                    closeRightPane();
                    void selectLedger(ledger.id);
                    setOpen(false);
                  }}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
        <Separator className="my-1" />
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setCreateLedgerOpen(true);
          }}
          className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-base font-medium text-gray-12 hover:bg-gray-3"
          data-testid="switcher-create-ledger"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.6} />
          <span>{t.ledger.createLedger}</span>
        </button>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Bottom-left Sidebar Member Widget (modeled after Image 2's Observe & Coach card).
 * Displays member avatar group, count, settlement progress bar, and direct `+ 添加成员` action.
 */
function SidebarMemberWidget({
  canAdmin,
  aaSummary,
}: {
  canAdmin: boolean;
  aaSummary: AASummaryDTO | null;
}) {
  const { t } = useT();
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const members = useLedgerStore((s) => s.members);
  const refreshLedgerMeta = useLedgerStore((s) => s.refreshLedgerMeta);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const navigate = useUiStore((s) => s.navigate);
  const pushToast = useUiStore((s) => s.pushToast);

  const [adding, setAdding] = React.useState(false);
  const [newName, setNewName] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const pendingTransfers = aaSummary?.simplifiedDebts.length ?? 0;
  const settledMembers = aaSummary
    ? aaSummary.members.filter((m) => m.netBalanceCents === 0).length
    : members.length;
  const progressPct =
    members.length > 0 ? Math.round((settledMembers * 100) / members.length) : 100;

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLedgerId || !newName.trim()) return;
    setBusy(true);
    try {
      await api.addVirtualMember(activeLedgerId, { displayName: newName.trim(), role: 'editor' });
      setNewName('');
      setAdding(false);
      await refreshLedgerMeta();
      bumpRevision();
      pushToast(t.ledger.addVirtualMember, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="rounded-[8px] border border-gray-6 bg-well/70 p-2.5 space-y-2"
      data-testid="sidebar-member-widget"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center -space-x-1.5">
          {members.slice(0, 4).map((m) => (
            <span
              key={m.id}
              title={m.displayName}
              className="t-avatar-item flex h-6 w-6 items-center justify-center rounded-full border border-gray-6 bg-card text-xs font-medium text-gray-12"
            >
              {getInitials(m.displayName)}
            </span>
          ))}
          {members.length > 4 && (
            <span className="flex h-6 w-6 items-center justify-center rounded-full border border-gray-6 bg-gray-4 text-xs font-medium text-gray-11">
              +{members.length - 4}
            </span>
          )}
        </div>
        <span className="money-num text-xs font-medium text-gray-12">
          {formatTemplate(t.ledger.memberCount, { count: members.length })}
        </span>
      </div>

      <div className="space-y-1">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-4">
          <div
            className="h-full rounded-full bg-gray-12 transition-[width] duration-300"
            style={{ width: `${Math.max(8, progressPct)}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-xs text-gray-11">
          <span className="money-num">
            {pendingTransfers === 0
              ? t.aa.allSettled
              : formatTemplate(t.aa.transferCount, { count: pendingTransfers })}
          </span>
          <button
            type="button"
            onClick={() => navigate('collaboration', 'members')}
            className="font-medium text-gray-12 hover:underline"
          >
            {t.ledger.manageMembers}
          </button>
        </div>
      </div>

      {canAdmin && (
        <>
          <SmoothCollapse open={adding}>
            <form onSubmit={handleQuickAdd} className="flex items-center gap-1 pt-0.5">
              <Input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t.ledger.memberNamePlaceholder}
                className="h-7 flex-1 text-xs"
                autoFocus
                data-testid="sidebar-add-member-input"
              />
              <Button
                variant="primary"
                size="iconSm"
                type="submit"
                disabled={busy || !newName.trim()}
                aria-label={t.common.add}
                data-testid="sidebar-add-member-confirm"
              >
                <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
              </Button>
            </form>
          </SmoothCollapse>

          {!adding && (
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              onClick={() => setAdding(true)}
              data-testid="sidebar-add-member-btn"
            >
              <UserPlus className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{t.ledger.addVirtualMember}</span>
            </Button>
          )}
        </>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t } = useT();
  const isDesktop = useMediaQuery('(min-width: 768px)');

  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const resetLedger = useLedgerStore((s) => s.reset);
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const ledgers = useLedgerStore((s) => s.ledgers);
  const members = useLedgerStore((s) => s.members);
  const revision = useLedgerStore((s) => s.revision);

  const interfaceMode = useUiStore((s) => s.interfaceMode);
  const setInterfaceMode = useUiStore((s) => s.setInterfaceMode);
  const simpleTab = useUiStore((s) => s.simpleTab);
  const setSimpleTab = useUiStore((s) => s.setSimpleTab);
  const activeDomain = useUiStore((s) => s.activeDomain);
  const domainSubPages = useUiStore((s) => s.domainSubPages);
  const setActiveDomain = useUiStore((s) => s.setActiveDomain);
  const navigate = useUiStore((s) => s.navigate);
  const rightPane = useUiStore((s) => s.rightPane);
  const openTxEditor = useUiStore((s) => s.openTxEditor);
  const closeRightPane = useUiStore((s) => s.closeRightPane);
  const setCreateLedgerOpen = useUiStore((s) => s.setCreateLedgerOpen);
  const setExportModalOpen = useUiStore((s) => s.setExportModalOpen);
  const setProfileModalOpen = useUiStore((s) => s.setProfileModalOpen);
  const globalSearchQuery = useUiStore((s) => s.globalSearchQuery);
  const setGlobalSearchQuery = useUiStore((s) => s.setGlobalSearchQuery);

  const searchInputRef = React.useRef<HTMLInputElement | null>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = React.useState(false);
  const [aaSummary, setAASummary] = React.useState<AASummaryDTO | null>(null);
  const [pendingReimbCount, setPendingReimbCount] = React.useState(0);

  // Fetch sidebar status metrics (AA summary + pending reimbursement count)
  React.useEffect(() => {
    if (!activeLedgerId) {
      setAASummary(null);
      setPendingReimbCount(0);
      return;
    }
    let cancelled = false;
    Promise.all([
      api.getAASummary(activeLedgerId).catch(() => null),
      api.getSummary(activeLedgerId).catch(() => null),
    ]).then(([aaRes, sumRes]) => {
      if (cancelled) return;
      setAASummary(aaRes);
      setPendingReimbCount(sumRes?.pendingReimbursements?.count ?? 0);
    });
    return () => {
      cancelled = true;
    };
  }, [activeLedgerId, revision]);

  // Cmd+K / Ctrl+K focuses global search bar
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isDesktop) {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        } else {
          setMobileSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDesktop]);

  const activeLedger = ledgers.find((l) => l.id === activeLedgerId);
  const myMember = members.find((m) => m.userId && m.userId === user?.id);
  const myRole = myMember?.role ?? activeLedger?.myRole ?? 'owner';
  const canWrite = myRole !== 'viewer';
  const canAdmin = myRole === 'owner' || myRole === 'admin';
  const pendingTransfers = aaSummary?.simplifiedDebts.length ?? 0;

  // TIER 1: ONLY 4 Top-Level Domains (ZERO duplication with secondary sidebar)
  const primaryDomains: Array<{
    id: PrimaryDomain;
    label: string;
    kubai: KubaiIconName;
  }> = [
    { id: 'ledger', label: t.nav.domains.ledger, kubai: 'ledger' },
    { id: 'aa', label: t.nav.domains.aa, kubai: 'aa' },
    { id: 'collaboration', label: t.nav.domains.collaboration, kubai: 'collaboration' },
    { id: 'settings', label: t.nav.domains.settings, kubai: 'settings' },
  ];

  // TIER 2: Strictly child sub-pages of the active Primary Domain
  type SecondaryItem = {
    id: AnySubPage;
    label: string;
    duotone: DuotoneIconName;
    count?: number;
    countTone?: 'neutral' | 'amber';
  };

  const secondaryItems: SecondaryItem[] = React.useMemo(() => {
    switch (activeDomain) {
      case 'ledger':
        return [
          { id: 'overview', label: t.nav.subPages.overview, duotone: 'overview' },
          { id: 'transactions', label: t.nav.subPages.transactions, duotone: 'list' },
          { id: 'calendar', label: t.nav.subPages.calendar, duotone: 'calendar' },
          { id: 'aa-only', label: t.nav.subPages['aa-only'], duotone: 'split' },
          {
            id: 'pending-reimbursement',
            label: t.nav.subPages['pending-reimbursement'],
            duotone: 'reimburse',
            count: pendingReimbCount > 0 ? pendingReimbCount : undefined,
            countTone: 'amber',
          },
        ];
      case 'aa':
        return [
          { id: 'balances', label: t.nav.subPages.balances, duotone: 'balance' },
          {
            id: 'simplified',
            label: t.nav.subPages.simplified,
            duotone: 'simplify',
            count: pendingTransfers > 0 ? pendingTransfers : undefined,
            countTone: 'neutral',
          },
          { id: 'pairwise', label: t.nav.subPages.pairwise, duotone: 'pairwise' },
          { id: 'split-bills', label: t.nav.subPages['split-bills'], duotone: 'reimburse' },
          { id: 'settlements', label: t.nav.subPages.settlements, duotone: 'history' },
        ];
      case 'collaboration':
        return [
          { id: 'members', label: t.nav.subPages.members, duotone: 'members' },
          { id: 'invites', label: t.nav.subPages.invites, duotone: 'invite' },
          { id: 'audit', label: t.nav.subPages.audit, duotone: 'audit' },
        ];
      case 'settings':
        return [
          { id: 'categories', label: t.nav.subPages.categories, duotone: 'categories' },
          { id: 'accounts', label: t.nav.subPages.accounts, duotone: 'accounts' },
          { id: 'tags', label: t.nav.subPages.tags, duotone: 'tags' },
          { id: 'recurring', label: t.nav.subPages.recurring, duotone: 'recurring' },
          { id: 'templates', label: t.nav.subPages.templates, duotone: 'templates' },
          { id: 'export', label: t.nav.subPages.export, duotone: 'export' },
          { id: 'preferences', label: t.nav.subPages.preferences, duotone: 'preferences' },
          { id: 'ai', label: t.nav.subPages.ai, duotone: 'ai' },
          { id: 'guide', label: t.nav.subPages.guide, duotone: 'guide' },
        ];
    }
  }, [activeDomain, pendingReimbCount, pendingTransfers, t.nav.subPages]);

  const activeSubPage = domainSubPages[activeDomain];
  const currentDomainLabel = t.nav.domains[activeDomain];
  const currentSubPageLabel = t.nav.subPages[activeSubPage];

  const isOnTransactionsView =
    activeDomain === 'ledger' &&
    (domainSubPages.ledger === 'transactions' ||
      domainSubPages.ledger === 'aa-only' ||
      domainSubPages.ledger === 'pending-reimbursement');

  const handleLogout = async () => {
    closeRightPane();
    resetLedger();
    await logout();
  };

  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnTransactionsView) {
      navigate('ledger', 'transactions');
    }
  };

  const handleSelectSecondary = (subId: AnySubPage) => {
    navigate(activeDomain, subId as never);
  };

  const renderRightPaneContent = () => {
    if (!rightPane) return null;
    if (rightPane.kind === 'tx-editor') {
      const paneKey = rightPane.tx?.id ?? rightPane.template?.id ?? rightPane.defaultDate ?? 'new';
      return (
        <PanelReveal panelKey={`tx-${paneKey}`}>
          <TransactionEditorPane
            key={paneKey}
            tx={rightPane.tx}
            defaultDate={rightPane.defaultDate}
            defaultType={rightPane.defaultType}
            template={rightPane.template}
            relatedTx={rightPane.relatedTx}
            onClose={closeRightPane}
          />
        </PanelReveal>
      );
    }
    return (
      <PanelReveal panelKey={`trace-${rightPane.memberId}`}>
        <MemberTracePane
          key={rightPane.memberId}
          memberId={rightPane.memberId}
          onClose={closeRightPane}
        />
      </PanelReveal>
    );
  };

  const renderUserDropdown = (opts: {
    side: 'right' | 'bottom';
    align: 'end' | 'start';
    sizeClass: string;
    triggerTestId: string;
    profileTestId: string;
    logoutTestId: string;
  }) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            't-btn flex items-center justify-center rounded-full border border-gray-6 bg-gray-12 text-xs font-semibold text-gray-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8',
            opts.sizeClass,
          )}
          aria-label={user?.displayName || user?.username}
          data-testid={opts.triggerTestId}
        >
          {getInitials(user?.displayName || user?.username || 'U')}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={opts.side}
        align={opts.align}
        sideOffset={8}
        className="min-w-[180px]"
      >
        <DropdownMenuLabel className="space-y-0.5 py-1.5">
          <div className="truncate text-base font-medium text-gray-12">
            {user?.displayName || user?.username}
          </div>
          {user?.username && (
            <div className="truncate font-mono text-xs font-normal text-gray-10">
              @{user.username}
            </div>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => setProfileModalOpen(true)}
          data-testid={opts.profileTestId}
        >
          <UserIcon className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
          <span>{t.profile.title}</span>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={handleLogout} data-testid={opts.logoutTestId}>
          <LogOut className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
          <span>{t.auth.logout}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  // =========================================================================
  // SIMPLE MODE SHELL (Ultra-calm, airy, 3-tab desktop top bar & mobile tabs)
  // =========================================================================
  if (interfaceMode === 'simple') {
    const simpleOptions: Array<{ value: SimpleTab; label: string }> = [
      { value: 'transactions', label: t.nav.transactions },
      { value: 'aa', label: t.nav.aa },
      { value: 'settings', label: t.nav.settings },
    ];

    if (isDesktop) {
      return (
        <TooltipProvider delayDuration={180}>
          <div
            className="flex h-dvh w-screen flex-col overflow-hidden bg-canvas"
            data-testid="simple-mode-shell"
          >
            {/* Single Airy Top Navigation Bar */}
            <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-gray-6 bg-card px-5">
              {/* Left: Brand + Compact Ledger Switcher */}
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSimpleTab('transactions')}
                  className="t-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8"
                  aria-label={t.brand.full}
                >
                  <BrandLogo className="h-6 w-6" />
                </button>
                <LedgerSwitcher compact />
              </div>

              {/* Center: Clean 3-tab concentric segmented nav */}
              <SegmentedControl
                value={simpleTab}
                onChange={setSimpleTab}
                layoutId="simple-desktop-nav"
                options={simpleOptions}
              />

              {/* Right: Full mode toggle + Theme + Avatar + Primary New Entry */}
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setInterfaceMode('full')}
                  data-testid="switch-full-mode-btn"
                >
                  <Maximize2 className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
                  <span>{t.interfaceMode.full}</span>
                </Button>
                <ThemeMenu side="bottom" align="end" size="icon" testId="simple-theme-toggle" />
                {renderUserDropdown({
                  side: 'bottom',
                  align: 'end',
                  sizeClass: 'h-8 w-8',
                  triggerTestId: 'user-menu-trigger',
                  profileTestId: 'open-profile-btn',
                  logoutTestId: 'logout-btn',
                })}
                {canWrite && (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => openTxEditor()}
                    data-testid="quick-add-tx-btn"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>{t.tx.newRecord}</span>
                  </Button>
                )}
              </div>
            </header>

            {/* Centered Airy Workspace + Optional Contextual Right Inspector */}
            <div className="min-h-0 flex-1 overflow-hidden">
              <PanelGroup direction="horizontal" autoSaveId="bookisle-simple-workspace-split">
                <Panel id="simple-main" order={1} minSize={50} className="flex h-full min-w-0 flex-col">
                  <main className="flex-1 overflow-y-auto px-6 py-5">
                    <div className="mx-auto w-full max-w-[960px]">{children}</div>
                  </main>
                </Panel>

                {rightPane && (
                  <>
                    <PanelResizeHandle className="w-[0.5px] bg-gray-6 transition-colors hover:w-[2px] hover:bg-gray-8" />
                    <Panel
                      id="simple-inspector"
                      order={2}
                      defaultSize={34}
                      minSize={26}
                      maxSize={48}
                      className="flex h-full min-w-0 flex-col bg-card"
                    >
                      {renderRightPaneContent()}
                    </Panel>
                  </>
                )}
              </PanelGroup>
            </div>
          </div>
        </TooltipProvider>
      );
    }

    // Simple Mode Mobile PWA (< md)
    const simpleMobileNav: Array<{
      id: SimpleTab;
      label: string;
      kubai: KubaiIconName;
      lucide: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    }> = [
      { id: 'transactions', label: t.nav.transactions, kubai: 'transactions', lucide: ListOrdered },
      { id: 'aa', label: t.nav.aa, kubai: 'aa', lucide: Scale },
      { id: 'settings', label: t.nav.settings, kubai: 'settings', lucide: Settings },
    ];

    return (
      <div className="flex min-h-dvh flex-col bg-canvas" data-testid="simple-mode-mobile-shell">
        <header className="sticky top-0 z-30 border-b border-gray-6 bg-card">
          <div className="flex h-12 items-center justify-between gap-2 px-3">
            <div className="flex min-w-0 items-center gap-2">
              <BrandLogo className="h-6 w-6" />
              <LedgerSwitcher compact />
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setInterfaceMode('full')}
                data-testid="mobile-switch-full-btn"
              >
                <Maximize2 className="h-3 w-3 text-gray-11" strokeWidth={1.5} />
                <span>{t.interfaceMode.fullShort}</span>
              </Button>
              {renderUserDropdown({
                side: 'bottom',
                align: 'end',
                sizeClass: 'h-7 w-7',
                triggerTestId: 'mobile-user-menu-trigger',
                profileTestId: 'mobile-open-profile-btn',
                logoutTestId: 'mobile-logout-btn',
              })}
            </div>
          </div>
        </header>

        <main className="flex-1 px-3 py-3.5 pb-24">{children}</main>

        {canWrite && (
          <button
            type="button"
            onClick={() => openTxEditor()}
            className="t-btn fixed bottom-16 right-4 z-30 flex h-11 w-11 items-center justify-center rounded-full border border-gray-12 bg-gray-12 text-gray-1 shadow-floating"
            aria-label={t.tx.newRecord}
            data-testid="mobile-fab-add"
          >
            <Plus className="h-5 w-5" strokeWidth={1.8} />
          </button>
        )}

        <nav
          className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-gray-6 bg-card px-2 pt-1"
          aria-label="Simple mobile navigation"
          data-testid="simple-mobile-bottom-nav"
        >
          {simpleMobileNav.map((item) => {
            const LucideIcon = item.lucide;
            const active = simpleTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSimpleTab(item.id)}
                className={cn(
                  'flex flex-col items-center justify-center gap-0.5 rounded-[6px] py-1 text-xs font-medium',
                  active ? 'font-semibold text-gray-12' : 'text-gray-11',
                )}
                data-testid={`simple-mobile-nav-${item.id}`}
              >
                {active ? (
                  <KubaiIcon name={item.kubai} size={18} />
                ) : (
                  <LucideIcon className="h-4 w-4" strokeWidth={1.5} />
                )}
                <span className="max-w-full truncate px-0.5">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <Dialog open={Boolean(rightPane)} onOpenChange={(o) => !o && closeRightPane()}>
          <DialogContent size="lg" className="h-[88dvh] p-0">
            {renderRightPaneContent()}
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  if (isDesktop) {
    return (
      <TooltipProvider delayDuration={180}>
        <div className="flex h-dvh w-screen overflow-hidden bg-canvas">
          {/* TIER 1: Far-Left Primary Kubai Icon Rail (56px, ONLY 4 Top-Level Domains) */}
          <aside
            className="flex w-[56px] shrink-0 flex-col items-center justify-between border-r border-gray-6 bg-card py-2.5"
            aria-label="Primary rail"
          >
            <div className="flex flex-col items-center gap-3">
              {/* Brand mark */}
              <button
                type="button"
                onClick={() => navigate('ledger', 'overview')}
                className="t-btn flex h-9 w-9 items-center justify-center rounded-[9px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8"
                aria-label={t.brand.full}
              >
                <BrandLogo className="h-7 w-7" />
              </button>

              {/* Tier-1 Kubai Layered Navigation Tiles (4 Domains) */}
              <nav className="flex flex-col items-center gap-1.5" aria-label="Primary">
                {primaryDomains.map((item) => {
                  const active = activeDomain === item.id;
                  return (
                    <Tooltip key={item.id}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => setActiveDomain(item.id)}
                          className={cn(
                            'group t-btn relative flex h-9 w-9 items-center justify-center rounded-[9px] border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8',
                            active
                              ? 'border-gray-6 bg-well shadow-card'
                              : 'border-transparent bg-transparent hover:bg-well/70',
                          )}
                          aria-label={item.label}
                          aria-current={active ? 'page' : undefined}
                          data-testid={`nav-domain-${item.id}`}
                        >
                          <KubaiIcon
                            name={item.kubai}
                            size={20}
                            className={cn(!active && 'opacity-70 group-hover:opacity-100')}
                          />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right" sideOffset={8}>
                        {item.label}
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </nav>
            </div>

            {/* Bottom Utility Stack (Theme Dropdown + Language Dropdown + User Menu) */}
            <div className="flex flex-col items-center gap-1.5">
              <ThemeMenu side="right" align="end" size="icon" testId="theme-toggle" />
              <LanguageMenu side="right" align="end" size="icon" testId="lang-toggle" />

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="t-btn mt-1 flex h-8 w-8 items-center justify-center rounded-full border border-gray-6 bg-gray-12 text-xs font-semibold text-gray-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8"
                    aria-label={user?.displayName || user?.username}
                    data-testid="user-menu-trigger"
                  >
                    {getInitials(user?.displayName || user?.username || 'U')}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="right" align="end" sideOffset={8} className="min-w-[180px]">
                  <DropdownMenuLabel className="space-y-0.5 py-1.5">
                    <div className="truncate text-base font-medium text-gray-12">
                      {user?.displayName || user?.username}
                    </div>
                    {user?.username && (
                      <div className="truncate font-mono text-xs font-normal text-gray-10">
                        @{user.username}
                      </div>
                    )}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => setProfileModalOpen(true)}
                    data-testid="open-profile-btn"
                  >
                    <UserIcon className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
                    <span>{t.profile.title}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleLogout} data-testid="logout-btn">
                    <LogOut className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
                    <span>{t.auth.logout}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </aside>

          {/* TIER 2: Secondary Contextual Sidebar (208px, strictly child sub-pages of active domain) */}
          <aside
            className="flex w-[208px] shrink-0 flex-col border-r border-gray-6 bg-card"
            aria-label="Workspace sidebar"
          >
            {/* Top Ledger Switcher + Direct Create Ledger button */}
            <div className="space-y-2 border-b border-gray-6 p-3">
              <LedgerSwitcher />
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={() => setCreateLedgerOpen(true)}
                data-testid="sidebar-create-ledger-btn"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.6} />
                <span>{t.ledger.createLedger}</span>
              </Button>
            </div>

            {/* Middle Contextual Sub-Page Navigation with Tier-2 Duotone Icons */}
            <nav className="flex-1 overflow-y-auto p-2.5" aria-label="Secondary">
              <div
                className="px-2.5 pb-1.5 pt-0.5 text-xs font-medium text-gray-10"
                data-testid="secondary-domain-heading"
              >
                {currentDomainLabel}
              </div>
              <div className="space-y-0.5">
                {secondaryItems.map((item) => {
                  const active = activeSubPage === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectSecondary(item.id)}
                      className={cn(
                        't-btn flex h-8 w-full items-center justify-between gap-2 rounded-[7px] border px-2.5 text-base font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8',
                        active
                          ? 'border-gray-6 bg-well text-gray-12'
                          : 'border-transparent text-gray-11 hover:bg-well/60 hover:text-gray-12',
                      )}
                      aria-current={active ? 'page' : undefined}
                      data-testid={`side-nav-${item.id}`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <DuotoneIcon
                          name={item.duotone}
                          size={16}
                          className={active ? 'text-gray-12' : 'text-gray-11'}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.count !== undefined && (
                        <span
                          className={cn(
                            'money-num shrink-0 rounded-[4px] border border-gray-6 bg-card px-1.5 text-xs font-medium',
                            item.countTone === 'amber' ? 'text-amber-11' : 'text-gray-11',
                          )}
                          data-testid={`side-nav-badge-${item.id}`}
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </nav>

            {/* Bottom Member Card Widget with direct + 添加成员 */}
            <div className="p-2.5 pt-0">
              <SidebarMemberWidget canAdmin={canAdmin} aaSummary={aaSummary} />
            </div>
          </aside>

          {/* Main Workspace Column */}
          <div className="flex min-w-0 flex-1 flex-col bg-canvas">
            {/* Unified Top Utility Header (56px) */}
            <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-gray-6 bg-card px-5">
              {/* Left Breadcrumb: <Ledger> / <Domain> / <SubPage> */}
              <div
                className="flex min-w-0 items-center gap-1.5 text-base"
                data-testid="top-breadcrumb"
              >
                <span className="truncate text-gray-11">{activeLedger?.name ?? t.brand.name}</span>
                <span className="text-gray-8">/</span>
                <span className="shrink-0 text-gray-11">{currentDomainLabel}</span>
                <span className="text-gray-8">/</span>
                <span className="truncate font-semibold text-gray-12">{currentSubPageLabel}</span>
              </div>

              {/* Center Global Search Pill with ⌘K */}
              <form
                onSubmit={handleGlobalSearchSubmit}
                className="relative hidden w-full max-w-[360px] lg:block"
              >
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-10"
                  strokeWidth={1.5}
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={globalSearchQuery}
                  onChange={(e) => {
                    setGlobalSearchQuery(e.target.value);
                    if (e.target.value.trim() && !isOnTransactionsView) {
                      navigate('ledger', 'transactions');
                    }
                  }}
                  placeholder={t.common.globalSearchPlaceholder}
                  className="h-8 w-full rounded-[8px] border border-gray-6 bg-well pl-8 pr-12 text-base text-gray-12 placeholder:text-gray-10 transition-colors focus:border-gray-8 focus:bg-card focus:outline-none"
                  data-testid="global-search-input"
                />
                {globalSearchQuery ? (
                  <button
                    type="button"
                    onClick={() => setGlobalSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-[4px] p-0.5 text-gray-11 hover:bg-gray-4 hover:text-gray-12"
                    aria-label={t.common.reset}
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                ) : (
                  <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-[4px] border border-gray-6 bg-card px-1.5 py-0.5 text-xs font-medium text-gray-11">
                    ⌘K
                  </kbd>
                )}
              </form>

              {/* Right Actions: Simple Mode Toggle + Export Excel + New Entry (ZERO sync indicator) */}
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  variant="ghost"
                  size="md"
                  onClick={() => setInterfaceMode('simple')}
                  data-testid="switch-simple-mode-btn"
                >
                  <Minimize2 className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
                  <span>{t.interfaceMode.simple}</span>
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => setExportModalOpen(true)}
                  data-testid="header-export-excel-btn"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
                  <span>{t.common.exportExcel}</span>
                </Button>
                {canWrite && (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => openTxEditor()}
                    data-testid="quick-add-tx-btn"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>{t.tx.newRecord}</span>
                  </Button>
                )}
              </div>
            </header>

            {/* Resizable Split Content Area (Main Workspace | Contextual Right Inspector) */}
            <div className="min-h-0 flex-1 overflow-hidden">
              <PanelGroup direction="horizontal" autoSaveId="bookisle-workspace-split">
                <Panel id="main-workspace" order={1} minSize={50} className="flex h-full min-w-0 flex-col">
                  <main className="flex-1 overflow-y-auto px-6 py-5">{children}</main>
                </Panel>

                {rightPane && (
                  <>
                    <PanelResizeHandle className="w-[0.5px] bg-gray-6 transition-colors hover:w-[2px] hover:bg-gray-8" />
                    <Panel
                      id="right-inspector"
                      order={2}
                      defaultSize={34}
                      minSize={26}
                      maxSize={48}
                      className="flex h-full min-w-0 flex-col bg-card"
                    >
                      {renderRightPaneContent()}
                    </Panel>
                  </>
                )}
              </PanelGroup>
            </div>
          </div>
        </div>
      </TooltipProvider>
    );
  }

  // Mobile (< md) PWA Layout
  const mobileNavItems: Array<{
    id: string;
    label: string;
    kubai: KubaiIconName;
    lucide: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    active: boolean;
    onSelect: () => void;
  }> = [
    {
      id: 'overview',
      label: t.nav.overview,
      kubai: 'overview',
      lucide: LayoutDashboard,
      active: activeDomain === 'ledger' && domainSubPages.ledger === 'overview',
      onSelect: () => navigate('ledger', 'overview'),
    },
    {
      id: 'transactions',
      label: t.nav.transactions,
      kubai: 'transactions',
      lucide: ListOrdered,
      active: isOnTransactionsView,
      onSelect: () => navigate('ledger', 'transactions'),
    },
    {
      id: 'calendar',
      label: t.nav.calendar,
      kubai: 'calendar',
      lucide: CalendarDays,
      active: activeDomain === 'ledger' && domainSubPages.ledger === 'calendar',
      onSelect: () => navigate('ledger', 'calendar'),
    },
    {
      id: 'aa',
      label: t.nav.aa,
      kubai: 'aa',
      lucide: Scale,
      active: activeDomain === 'aa',
      onSelect: () => setActiveDomain('aa'),
    },
    {
      id: 'collaboration',
      label: t.nav.collaboration,
      kubai: 'collaboration',
      lucide: Users,
      active: activeDomain === 'collaboration',
      onSelect: () => setActiveDomain('collaboration'),
    },
    {
      id: 'settings',
      label: t.nav.settings,
      kubai: 'settings',
      lucide: Settings,
      active: activeDomain === 'settings',
      onSelect: () => setActiveDomain('settings'),
    },
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      {/* Compact mobile top header (Ledger switcher + Search + Export + Theme + Lang; ZERO sync badge) */}
      <header className="sticky top-0 z-30 border-b border-gray-6 bg-card">
        <div className="flex h-12 items-center justify-between gap-2 px-3">
          <div className="flex min-w-0 items-center gap-2">
            <BrandLogo className="h-6 w-6" />
            <LedgerSwitcher compact />
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              variant="ghost"
              size="iconSm"
              onClick={() => setInterfaceMode('simple')}
              aria-label={t.interfaceMode.simple}
              title={t.interfaceMode.simple}
              data-testid="mobile-switch-simple-btn"
            >
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Button>
            <Button
              variant="ghost"
              size="iconSm"
              onClick={() => setMobileSearchOpen((v) => !v)}
              aria-label={t.common.search}
            >
              <Search className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Button>
            <Button
              variant="ghost"
              size="iconSm"
              onClick={() => setExportModalOpen(true)}
              aria-label={t.common.exportExcel}
              data-testid="mobile-export-btn"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Button>
            <ThemeMenu side="bottom" align="end" size="iconSm" testId="mobile-theme-toggle" />
            <LanguageMenu side="bottom" align="end" size="iconSm" testId="mobile-lang-toggle" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="t-btn ml-0.5 flex h-7 w-7 items-center justify-center rounded-full border border-gray-6 bg-gray-12 text-xs font-semibold text-gray-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-8"
                  aria-label={user?.displayName || user?.username}
                  data-testid="mobile-user-menu-trigger"
                >
                  {getInitials(user?.displayName || user?.username || 'U')}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="bottom" align="end" sideOffset={6} className="min-w-[180px]">
                <DropdownMenuLabel className="space-y-0.5 py-1.5">
                  <div className="truncate text-base font-medium text-gray-12">
                    {user?.displayName || user?.username}
                  </div>
                  {user?.username && (
                    <div className="truncate font-mono text-xs font-normal text-gray-10">
                      @{user.username}
                    </div>
                  )}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setProfileModalOpen(true)}
                  data-testid="mobile-open-profile-btn"
                >
                  <UserIcon className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
                  <span>{t.profile.title}</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleLogout} data-testid="mobile-logout-btn">
                  <LogOut className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
                  <span>{t.auth.logout}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <SmoothCollapse open={mobileSearchOpen}>
          <form onSubmit={handleGlobalSearchSubmit} className="border-t border-gray-6 px-3 py-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-10"
                strokeWidth={1.5}
              />
              <Input
                value={globalSearchQuery}
                onChange={(e) => {
                  setGlobalSearchQuery(e.target.value);
                  if (e.target.value.trim() && !isOnTransactionsView) {
                    navigate('ledger', 'transactions');
                  }
                }}
                placeholder={t.common.globalSearchPlaceholder}
                className="h-8 pl-8 text-base"
              />
            </div>
          </form>
        </SmoothCollapse>
      </header>

      {/* Main content */}
      <main className="flex-1 px-3 py-3.5 pb-24">{children}</main>

      {/* Floating quick record button */}
      {canWrite && (
        <button
          type="button"
          onClick={() => openTxEditor()}
          className="t-btn fixed bottom-16 right-4 z-30 flex h-11 w-11 items-center justify-center rounded-full border border-gray-12 bg-gray-12 text-gray-1 shadow-floating"
          aria-label={t.tx.newRecord}
          data-testid="mobile-fab-add"
        >
          <Plus className="h-5 w-5" strokeWidth={1.8} />
        </button>
      )}

      {/* Mobile bottom tab bar (Kubai Tier-1 active / Fine Tier-3 inactive) */}
      <nav
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-gray-6 bg-card px-1 pt-1"
        aria-label="Mobile navigation"
      >
        {mobileNavItems.map((item) => {
          const LucideIcon = item.lucide;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onSelect}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 rounded-[6px] py-1 text-xs font-medium',
                item.active ? 'text-gray-12 font-semibold' : 'text-gray-11',
              )}
              data-testid={`mobile-nav-${item.id}`}
            >
              {item.active ? (
                <KubaiIcon name={item.kubai} size={18} />
              ) : (
                <LucideIcon className="h-4 w-4" strokeWidth={1.5} />
              )}
              <span className="max-w-full truncate px-0.5">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Sheet Dialog for rightPane */}
      <Dialog open={Boolean(rightPane)} onOpenChange={(o) => !o && closeRightPane()}>
        <DialogContent size="lg" className="h-[88dvh] p-0">
          {renderRightPaneContent()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
