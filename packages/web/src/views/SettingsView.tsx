import * as React from 'react';
import {
  Download,
  FileSpreadsheet,
  GripVertical,
  Play,
  Plus,
  Trash2,
  Zap,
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
import { formatMoney, parseYuanStringToCents, todayISO } from '../lib/format';
import type {
  AccountType,
  Category,
  QuickTemplateDTO,
  RecurringFrequency,
  TransactionType,
} from '../lib/types';
import { cn } from '../lib/utils';
import { useT } from '../i18n';
import { useLedgerStore } from '../store/useLedgerStore';
import { applyCustomOrder, useUiStore, type SettingsSubPage } from '../store/useUiStore';
import { Panel, PanelBody, PanelHeader } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Switch } from '../components/ui/switch';
import { SegmentedControl } from '../components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { LanguageMenu } from '../components/PreferenceMenus';
import { SettingsAiSection } from '../components/SettingsAiSection';
import { SettingsGuideSection } from '../components/SettingsGuideSection';
import { DatePicker } from '../components/ui/date-picker';
import { PanelRowsSkeleton } from '../components/ui/skeleton';

function SortableRow({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className="flex items-center justify-between gap-2 px-4 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="cursor-grab text-gray-9 hover:text-gray-11 active:cursor-grabbing"
          aria-label="Drag"
        >
          <GripVertical className="h-3.5 w-3.5" strokeWidth={1.5} />
        </button>
        {children}
      </div>
    </div>
  );
}

export function SettingsView() {
  const { t } = useT();
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const loadingLedger = useLedgerStore((s) => s.loadingLedger);
  const ledgers = useLedgerStore((s) => s.ledgers);
  const categories = useLedgerStore((s) => s.categories);
  const accounts = useLedgerStore((s) => s.accounts);
  const tags = useLedgerStore((s) => s.tags);
  const recurringRules = useLedgerStore((s) => s.recurringRules);
  const templates = useLedgerStore((s) => s.templates);
  const refreshLedgerMeta = useLedgerStore((s) => s.refreshLedgerMeta);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);

  const settingsSubPage = useUiStore((s) => s.domainSubPages.settings);
  const navigate = useUiStore((s) => s.navigate);
  const interfaceMode = useUiStore((s) => s.interfaceMode);
  const setInterfaceMode = useUiStore((s) => s.setInterfaceMode);
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const autoExpandAAInMultiMember = useUiStore((s) => s.autoExpandAAInMultiMember);
  const setAutoExpandAAInMultiMember = useUiStore((s) => s.setAutoExpandAAInMultiMember);
  const categoryOrder = useUiStore((s) => s.categoryOrder);
  const setCategoryOrder = useUiStore((s) => s.setCategoryOrder);
  const templateOrder = useUiStore((s) => s.templateOrder);
  const setTemplateOrder = useUiStore((s) => s.setTemplateOrder);
  const openTxEditor = useUiStore((s) => s.openTxEditor);
  const setExportModalOpen = useUiStore((s) => s.setExportModalOpen);
  const pushToast = useUiStore((s) => s.pushToast);

  // Forms
  const [catName, setCatName] = React.useState('');
  const [catType, setCatType] = React.useState<'expense' | 'income'>('expense');
  const [accName, setAccName] = React.useState('');
  const [accType, setAccType] = React.useState<AccountType>('bank');
  const [accInitial, setAccInitial] = React.useState('0.00');
  const [tagName, setTagName] = React.useState('');

  const [recName, setRecName] = React.useState('');
  const [recType, setRecType] = React.useState<TransactionType>('expense');
  const [recAmount, setRecAmount] = React.useState('');
  const [recFreq, setRecFreq] = React.useState<RecurringFrequency>('monthly');
  const [recNextDate, setRecNextDate] = React.useState(todayISO());

  const activeLedger = ledgers.find((l) => l.id === activeLedgerId);

  const orderedCategories = React.useMemo(
    () =>
      applyCustomOrder(
        categories,
        activeLedgerId ? categoryOrder[activeLedgerId] : undefined,
      ),
    [categories, activeLedgerId, categoryOrder],
  );

  const orderedTemplates = React.useMemo(
    () =>
      applyCustomOrder(
        templates,
        activeLedgerId ? templateOrder[activeLedgerId] : undefined,
      ),
    [templates, activeLedgerId, templateOrder],
  );

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const handleCategoryDragEnd = (event: DragEndEvent) => {
    if (!activeLedgerId) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = orderedCategories.findIndex((c) => c.id === active.id);
    const newIndex = orderedCategories.findIndex((c) => c.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const next = arrayMove(orderedCategories, oldIndex, newIndex);
    const ids = next.map((c) => c.id);
    setCategoryOrder(activeLedgerId, ids);
    void api.reorderCategories(activeLedgerId, ids).catch(() => undefined);
  };

  const handleTemplateDragEnd = (event: DragEndEvent) => {
    if (!activeLedgerId) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = orderedTemplates.findIndex((x) => x.id === active.id);
    const newIndex = orderedTemplates.findIndex((x) => x.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const next = arrayMove(orderedTemplates, oldIndex, newIndex);
    const ids = next.map((x) => x.id);
    setTemplateOrder(activeLedgerId, ids);
    void api.reorderTemplates(activeLedgerId, ids).catch(() => undefined);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLedgerId || !catName.trim()) return;
    try {
      await api.createCategory(activeLedgerId, { name: catName.trim(), type: catType });
      setCatName('');
      await refreshLedgerMeta();
      pushToast(t.settings.addCategory, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    }
  };

  const handleDeleteCategory = async (cat: Category) => {
    if (!activeLedgerId) return;
    try {
      await api.deleteCategory(activeLedgerId, cat.id);
      await refreshLedgerMeta();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    }
  };

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLedgerId || !accName.trim()) return;
    const cents = parseYuanStringToCents(accInitial) ?? 0;
    try {
      await api.createAccount(activeLedgerId, {
        name: accName.trim(),
        type: accType,
        initialBalanceCents: cents,
      });
      setAccName('');
      setAccInitial('0.00');
      await refreshLedgerMeta();
      pushToast(t.settings.addAccount, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLedgerId || !tagName.trim()) return;
    try {
      await api.createTag(activeLedgerId, { name: tagName.trim() });
      setTagName('');
      await refreshLedgerMeta();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    }
  };

  const handleAddRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLedgerId || !recName.trim()) return;
    const cents = parseYuanStringToCents(recAmount);
    if (!cents || cents <= 0) return;
    try {
      await api.createRecurring(activeLedgerId, {
        name: recName.trim(),
        type: recType,
        amountCents: cents,
        categoryId:
          categories.find((c) => c.type === (recType === 'income' ? 'income' : 'expense'))?.id ??
          null,
        accountId: accounts[0]?.id ?? null,
        frequency: recFreq,
        nextRunDate: recNextDate,
      });
      setRecName('');
      setRecAmount('');
      await refreshLedgerMeta();
      pushToast(t.settings.addRecurring, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
    }
  };

  const handleRunDueRecurring = async () => {
    if (!activeLedgerId) return;
    try {
      const res = await api.runDueRecurring(activeLedgerId);
      await refreshLedgerMeta();
      bumpRevision();
      pushToast(`${t.settings.runDueRecurring} (${res.generatedCount ?? 0})`, 'jade');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'crimson');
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

  const mobileSubPages: Array<{ id: SettingsSubPage; label: string }> = [
    { id: 'categories', label: t.nav.subPages.categories },
    { id: 'accounts', label: t.nav.subPages.accounts },
    { id: 'tags', label: t.nav.subPages.tags },
    { id: 'recurring', label: t.nav.subPages.recurring },
    { id: 'templates', label: t.nav.subPages.templates },
    { id: 'export', label: t.nav.subPages.export },
    { id: 'preferences', label: t.nav.subPages.preferences },
    { id: 'ai', label: t.nav.subPages.ai },
    { id: 'guide', label: t.nav.subPages.guide },
  ];

  const showLoadingSkeleton =
    loadingLedger &&
    settingsSubPage !== 'export' &&
    settingsSubPage !== 'preferences' &&
    settingsSubPage !== 'ai' &&
    settingsSubPage !== 'guide';

  return (
    <div className="space-y-4">
      {/* Mobile-only horizontal scrollable pill switcher (Desktop controlled directly by Tier-2 sidebar) */}
      <div className="flex items-center gap-1.5 overflow-x-auto overflow-y-hidden pb-0.5 md:hidden">
        {mobileSubPages.map((item) => {
          const active = settingsSubPage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate('settings', item.id)}
              className={cn(
                't-btn shrink-0 rounded-[7px] border px-2.5 py-1 text-xs font-medium',
                active
                  ? 'border-gray-12 bg-gray-12 text-gray-1'
                  : 'border-gray-6 bg-card text-gray-11 hover:text-gray-12',
              )}
              data-testid={`mobile-settings-tab-${item.id}`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Loading skeleton when switching ledgers */}
      {showLoadingSkeleton && <PanelRowsSkeleton rows={5} />}

      {/* Categories with @dnd-kit/sortable */}
      {!showLoadingSkeleton && settingsSubPage === 'categories' && (
        <Panel className="overflow-hidden">
          <PanelHeader>
            <span className="text-base font-semibold text-gray-12">
              {t.nav.subPages.categories}
            </span>
            <span className="text-xs text-gray-11">{t.common.dragToReorder}</span>
          </PanelHeader>
          <div className="divide-y divide-gray-6">
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleCategoryDragEnd}
            >
              <SortableContext
                items={orderedCategories.map((c) => c.id)}
                strategy={verticalListSortingStrategy}
              >
                {orderedCategories.map((cat) => (
                  <SortableRow key={cat.id} id={cat.id}>
                    <div className="flex flex-1 items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-base text-gray-12">{cat.name}</span>
                        <Badge variant={cat.type === 'income' ? 'jade' : 'neutral'}>
                          {cat.type === 'income' ? t.tx.types.income : t.tx.types.expense}
                        </Badge>
                      </div>
                      <Button
                        variant="ghost"
                        size="iconSm"
                        onClick={() => void handleDeleteCategory(cat)}
                      >
                        <Trash2
                          className="h-3.5 w-3.5 text-gray-11 hover:text-crimson-11"
                          strokeWidth={1.6}
                        />
                      </Button>
                    </div>
                  </SortableRow>
                ))}
              </SortableContext>
            </DndContext>
          </div>
          <form
            onSubmit={handleAddCategory}
            className="flex flex-wrap items-center gap-2 border-t border-gray-6 bg-rail px-4 py-2.5"
          >
            <Select value={catType} onValueChange={(v) => setCatType(v as 'expense' | 'income')}>
              <SelectTrigger className="h-7 w-24 bg-card text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="expense">{t.tx.types.expense}</SelectItem>
                <SelectItem value="income">{t.tx.types.income}</SelectItem>
              </SelectContent>
            </Select>
            <Input
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder={t.common.name}
              className="h-7 w-48 text-xs"
            />
            <Button variant="primary" size="sm" type="submit" disabled={!catName.trim()}>
              <Plus className="h-3.5 w-3.5" strokeWidth={1.6} />
              {t.settings.addCategory}
            </Button>
          </form>
        </Panel>
      )}

      {/* Accounts */}
      {!showLoadingSkeleton && settingsSubPage === 'accounts' && (
        <Panel className="overflow-hidden">
          <PanelHeader>
            <span className="text-base font-semibold text-gray-12">{t.nav.subPages.accounts}</span>
          </PanelHeader>
          <div className="divide-y divide-gray-6">
            {accounts.map((acc) => (
              <div key={acc.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-base font-medium text-gray-12">{acc.name}</span>
                  <Badge variant="neutral">
                    {t.settings.accountTypes[acc.type as keyof typeof t.settings.accountTypes] ??
                      acc.type}
                  </Badge>
                </div>
                <div className="flex items-center gap-3">
                  <span className="money-num text-base font-medium text-gray-12">
                    {formatMoney(acc.currentBalanceCents ?? acc.initialBalanceCents ?? 0)}
                  </span>
                  <Button
                    variant="ghost"
                    size="iconSm"
                    onClick={async () => {
                      if (!activeLedgerId) return;
                      await api.deleteAccount(activeLedgerId, acc.id);
                      await refreshLedgerMeta();
                    }}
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
          <form
            onSubmit={handleAddAccount}
            className="flex flex-wrap items-center gap-2 border-t border-gray-6 bg-rail px-4 py-2.5"
          >
            <Input
              value={accName}
              onChange={(e) => setAccName(e.target.value)}
              placeholder={t.common.name}
              className="h-7 w-40 text-xs"
            />
            <Select value={accType} onValueChange={(v) => setAccType(v as AccountType)}>
              <SelectTrigger className="h-7 w-28 bg-card text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(
                  ['cash', 'bank', 'alipay', 'wechat', 'credit', 'investment', 'other'] as AccountType[]
                ).map((k) => (
                  <SelectItem key={k} value={k}>
                    {t.settings.accountTypes[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              value={accInitial}
              onChange={(e) => setAccInitial(e.target.value)}
              inputMode="decimal"
              placeholder={t.settings.initialBalance}
              className="money-num h-7 w-28 text-right text-xs"
            />
            <Button variant="primary" size="sm" type="submit" disabled={!accName.trim()}>
              <Plus className="h-3.5 w-3.5" strokeWidth={1.6} />
              {t.settings.addAccount}
            </Button>
          </form>
        </Panel>
      )}

      {/* Tags */}
      {!showLoadingSkeleton && settingsSubPage === 'tags' && (
        <Panel>
          <PanelHeader>
            <span className="text-base font-semibold text-gray-12">{t.nav.subPages.tags}</span>
          </PanelHeader>
          <PanelBody className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {tags.length === 0 ? (
                <span className="text-xs text-gray-11">{t.common.empty}</span>
              ) : (
                tags.map((tag) => (
                  <div
                    key={tag.id}
                    className="inline-flex items-center gap-1.5 rounded-[4px] border border-gray-6 bg-well px-2 py-1 text-xs text-gray-12"
                  >
                    <span>#{tag.name}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!activeLedgerId) return;
                        await api.deleteTag(activeLedgerId, tag.id);
                        await refreshLedgerMeta();
                      }}
                      className="text-gray-11 hover:text-crimson-11"
                    >
                      <Trash2 className="h-3 w-3" strokeWidth={1.6} />
                    </button>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleAddTag} className="flex items-center gap-2">
              <Input
                value={tagName}
                onChange={(e) => setTagName(e.target.value)}
                placeholder={t.common.name}
                className="h-7 w-44 text-xs"
              />
              <Button variant="primary" size="sm" type="submit" disabled={!tagName.trim()}>
                <Plus className="h-3.5 w-3.5" strokeWidth={1.6} />
                {t.settings.addTag}
              </Button>
            </form>
          </PanelBody>
        </Panel>
      )}

      {/* Recurring Bills */}
      {!showLoadingSkeleton && settingsSubPage === 'recurring' && (
        <Panel className="overflow-hidden">
          <PanelHeader>
            <span className="text-base font-semibold text-gray-12">{t.nav.subPages.recurring}</span>
            <Button variant="secondary" size="sm" onClick={handleRunDueRecurring}>
              <Play className="h-3.5 w-3.5" strokeWidth={1.6} />
              {t.settings.runDueRecurring}
            </Button>
          </PanelHeader>
          <div className="divide-y divide-gray-6">
            {recurringRules.length === 0 ? (
              <PanelBody className="py-6 text-center text-xs text-gray-11">
                {t.common.empty}
              </PanelBody>
            ) : (
              recurringRules.map((rule) => (
                <div
                  key={rule.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-base font-medium text-gray-12">{rule.name}</span>
                      <Badge variant="neutral">{t.settings.frequency[rule.frequency]}</Badge>
                    </div>
                    <div className="money-num text-xs text-gray-11">
                      {t.settings.nextRunDate} {rule.nextRunDate.slice(0, 10)}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="money-num text-base font-semibold text-gray-12">
                      {formatMoney(rule.amountCents)}
                    </span>
                    <Switch
                      checked={rule.isActive}
                      onCheckedChange={async (checked) => {
                        if (!activeLedgerId) return;
                        await api.updateRecurring(activeLedgerId, rule.id, { isActive: checked });
                        await refreshLedgerMeta();
                      }}
                    />
                    <Button
                      variant="ghost"
                      size="iconSm"
                      onClick={async () => {
                        if (!activeLedgerId) return;
                        await api.deleteRecurring(activeLedgerId, rule.id);
                        await refreshLedgerMeta();
                      }}
                    >
                      <Trash2
                        className="h-3.5 w-3.5 text-gray-11 hover:text-crimson-11"
                        strokeWidth={1.6}
                      />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
          <form
            onSubmit={handleAddRecurring}
            className="flex flex-wrap items-center gap-2 border-t border-gray-6 bg-rail px-4 py-2.5"
          >
            <Input
              value={recName}
              onChange={(e) => setRecName(e.target.value)}
              placeholder={t.common.name}
              className="h-7 w-36 text-xs"
            />
            <Select value={recType} onValueChange={(v) => setRecType(v as TransactionType)}>
              <SelectTrigger className="h-7 w-24 bg-card text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="expense">{t.tx.types.expense}</SelectItem>
                <SelectItem value="income">{t.tx.types.income}</SelectItem>
              </SelectContent>
            </Select>
            <Input
              value={recAmount}
              onChange={(e) => setRecAmount(e.target.value)}
              inputMode="decimal"
              placeholder={t.common.amount}
              className="money-num h-7 w-24 text-right text-xs"
            />
            <Select value={recFreq} onValueChange={(v) => setRecFreq(v as RecurringFrequency)}>
              <SelectTrigger className="h-7 w-24 bg-card text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['daily', 'weekly', 'monthly', 'yearly'] as RecurringFrequency[]).map((f) => (
                  <SelectItem key={f} value={f}>
                    {t.settings.frequency[f]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <DatePicker
              value={recNextDate}
              onChange={setRecNextDate}
              size="sm"
              className="w-[136px]"
              aria-label={t.settings.nextRunDate}
              data-testid="recurring-next-date"
            />
            <Button
              variant="primary"
              size="sm"
              type="submit"
              disabled={!recName.trim() || !recAmount.trim()}
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.6} />
              {t.settings.addRecurring}
            </Button>
          </form>
        </Panel>
      )}

      {/* Quick Templates with @dnd-kit/sortable */}
      {!showLoadingSkeleton && settingsSubPage === 'templates' && (
        <Panel className="overflow-hidden">
          <PanelHeader>
            <span className="text-base font-semibold text-gray-12">{t.nav.subPages.templates}</span>
            <span className="text-xs text-gray-11">{t.common.dragToReorder}</span>
          </PanelHeader>
          {orderedTemplates.length === 0 ? (
            <PanelBody className="py-6 text-center text-xs text-gray-11">
              {t.common.empty}
            </PanelBody>
          ) : (
            <div className="divide-y divide-gray-6">
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleTemplateDragEnd}
              >
                <SortableContext
                  items={orderedTemplates.map((x) => x.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {orderedTemplates.map((tpl: QuickTemplateDTO) => (
                    <SortableRow key={tpl.id} id={tpl.id}>
                      <div className="flex flex-1 items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-base font-medium text-gray-12">{tpl.name}</span>
                          <Badge variant="neutral">{t.tx.types[tpl.type]}</Badge>
                        </div>
                        <div className="flex items-center gap-2">
                          {tpl.amountCents != null && (
                            <span className="money-num text-xs text-gray-11">
                              {formatMoney(tpl.amountCents)}
                            </span>
                          )}
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openTxEditor({ template: tpl })}
                          >
                            <Zap className="h-3.5 w-3.5" strokeWidth={1.6} />
                            {t.common.apply}
                          </Button>
                          <Button
                            variant="ghost"
                            size="iconSm"
                            onClick={async () => {
                              if (!activeLedgerId) return;
                              await api.deleteTemplate(activeLedgerId, tpl.id);
                              await refreshLedgerMeta();
                            }}
                          >
                            <Trash2
                              className="h-3.5 w-3.5 text-gray-11 hover:text-crimson-11"
                              strokeWidth={1.6}
                            />
                          </Button>
                        </div>
                      </div>
                    </SortableRow>
                  ))}
                </SortableContext>
              </DndContext>
            </div>
          )}
        </Panel>
      )}

      {/* Data Export */}
      {settingsSubPage === 'export' && (
        <Panel>
          <PanelHeader>
            <span className="text-base font-semibold text-gray-12">{t.nav.subPages.export}</span>
          </PanelHeader>
          <PanelBody className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              onClick={() => setExportModalOpen(true)}
              data-testid="settings-export-excel-btn"
            >
              <FileSpreadsheet className="h-4 w-4" strokeWidth={1.5} />
              {t.settings.exportExcel}
            </Button>
            <Button variant="secondary" onClick={() => void handleExport('json')}>
              <Download className="h-4 w-4" strokeWidth={1.5} />
              {t.settings.exportJson}
            </Button>
            <Button variant="secondary" onClick={() => void handleExport('csv')}>
              <Download className="h-4 w-4" strokeWidth={1.5} />
              {t.settings.exportCsv}
            </Button>
          </PanelBody>
        </Panel>
      )}

      {/* Preferences */}
      {settingsSubPage === 'preferences' && (
        <Panel>
          <PanelHeader>
            <span className="text-base font-semibold text-gray-12">
              {t.nav.subPages.preferences}
            </span>
          </PanelHeader>
          <PanelBody className="divide-y divide-gray-6 p-0">
            <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
              <span className="text-base font-medium text-gray-12">{t.interfaceMode.title}</span>
              <SegmentedControl
                value={interfaceMode}
                onChange={setInterfaceMode}
                layoutId="settings-interface-mode-seg"
                options={[
                  { value: 'full', label: t.interfaceMode.full },
                  { value: 'simple', label: t.interfaceMode.simple },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
              <span className="text-base font-medium text-gray-12">{t.settings.theme}</span>
              <SegmentedControl
                value={theme}
                onChange={setTheme}
                layoutId="settings-theme-seg"
                options={[
                  { value: 'light', label: t.common.light },
                  { value: 'dark', label: t.common.dark },
                  { value: 'system', label: t.common.system },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
              <span className="text-base font-medium text-gray-12">{t.common.language}</span>
              <LanguageMenu
                side="bottom"
                align="end"
                size="md"
                showLabel
                testId="settings-lang-menu"
              />
            </div>

            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <span className="text-base font-medium text-gray-12">{t.settings.autoExpandAA}</span>
              <Switch
                checked={autoExpandAAInMultiMember}
                onCheckedChange={setAutoExpandAAInMultiMember}
                data-testid="settings-auto-aa-switch"
              />
            </div>
          </PanelBody>
        </Panel>
      )}

      {/* AI Integration */}
      {settingsSubPage === 'ai' && <SettingsAiSection />}

      {/* User Guide */}
      {settingsSubPage === 'guide' && <SettingsGuideSection />}
    </div>
  );
}
