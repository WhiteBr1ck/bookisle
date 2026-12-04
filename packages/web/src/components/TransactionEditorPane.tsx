import * as React from 'react';
import {
  AlertTriangle,
  Check,
  Paperclip,
  Printer,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { formatBasisPoints, parsePercentToBasisPoints } from '@bookisle/core';
import { api, type TransactionUpsertPayload } from '../lib/api';
import {
  formatMoney,
  formatMoneyPlain,
  parseYuanStringToCents,
  todayISO,
} from '../lib/format';
import { previewSplit } from '../lib/splitPreview';
import type {
  AttachmentDTO,
  QuickTemplateDTO,
  RecurringFrequency,
  ReimbursementStatus,
  SplitDirection,
  SplitMode,
  SplitParticipantInput,
  SplitPayer,
  TransactionDTO,
  TransactionType,
} from '../lib/types';
import { cn } from '../lib/utils';
import { formatTemplate, useT } from '../i18n';
import { useAuthStore } from '../store/useAuthStore';
import { useLedgerStore } from '../store/useLedgerStore';
import { useUiStore } from '../store/useUiStore';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { DatePicker } from './ui/date-picker';
import { Badge } from './ui/badge';
import { Switch } from './ui/switch';
import { Checkbox } from './ui/checkbox';
import { SegmentedControl } from './ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { Separator } from './ui/separator';
import { SmoothCollapse, TextSwap } from './ui/transitions';

interface TransactionEditorPaneProps {
  tx?: TransactionDTO;
  defaultDate?: string;
  defaultType?: TransactionType;
  template?: QuickTemplateDTO;
  relatedTx?: TransactionDTO;
  onClose: () => void;
}

const TX_TYPES: TransactionType[] = ['expense', 'income', 'transfer', 'refund', 'reimbursement'];
const SPLIT_MODES: SplitMode[] = ['equal', 'percentage', 'shares', 'exact'];

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('File read failed'));
    reader.readAsDataURL(file);
  });
}

export function TransactionEditorPane({
  tx,
  defaultDate,
  defaultType,
  template,
  relatedTx,
  onClose,
}: TransactionEditorPaneProps) {
  const { t } = useT();
  const user = useAuthStore((s) => s.user);
  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const ledgers = useLedgerStore((s) => s.ledgers);
  const members = useLedgerStore((s) => s.members);
  const accounts = useLedgerStore((s) => s.accounts);
  const categories = useLedgerStore((s) => s.categories);
  const tags = useLedgerStore((s) => s.tags);
  const templates = useLedgerStore((s) => s.templates);
  const refreshLedgerMeta = useLedgerStore((s) => s.refreshLedgerMeta);
  const bumpRevision = useLedgerStore((s) => s.bumpRevision);
  const pushToast = useUiStore((s) => s.pushToast);
  const openReceiptModal = useUiStore((s) => s.openReceiptModal);
  const autoExpandAAInMultiMember = useUiStore((s) => s.autoExpandAAInMultiMember);
  const interfaceMode = useUiStore((s) => s.interfaceMode);
  const isSimple = interfaceMode === 'simple';

  const isEdit = Boolean(tx);
  const activeLedger = ledgers.find((l) => l.id === activeLedgerId);
  const isCollaborativeLedger =
    members.length >= 2 || (activeLedger != null && activeLedger.type !== 'personal');

  const initialType: TransactionType =
    tx?.type ?? template?.type ?? defaultType ?? (relatedTx ? 'refund' : 'expense');

  const sourceSplit = tx?.splitResult ?? relatedTx?.splitResult ?? null;
  const myMember = members.find((m) => m.userId && m.userId === user?.id);
  const defaultPayerId = myMember?.id ?? members[0]?.id ?? '';
  const canAdmin =
    (myMember?.role ?? activeLedger?.myRole ?? 'owner') === 'owner' ||
    (myMember?.role ?? activeLedger?.myRole ?? 'owner') === 'admin';

  const [type, setType] = React.useState<TransactionType>(initialType);
  const [amountInput, setAmountInput] = React.useState<string>(() => {
    const cents = tx?.amountCents ?? template?.amountCents ?? relatedTx?.amountCents ?? 0;
    return cents && cents > 0 ? formatMoneyPlain(cents) : '';
  });
  const [categoryId, setCategoryId] = React.useState<string>(
    tx?.categoryId ?? template?.categoryId ?? relatedTx?.categoryId ?? '',
  );
  const [accountId, setAccountId] = React.useState<string>(
    tx?.accountId ?? template?.accountId ?? accounts[0]?.id ?? '',
  );
  const [fromAccountId, setFromAccountId] = React.useState<string>(
    tx?.fromAccountId ?? tx?.accountId ?? template?.accountId ?? accounts[0]?.id ?? '',
  );
  const [toAccountId, setToAccountId] = React.useState<string>(
    tx?.toAccountId ?? template?.toAccountId ?? accounts[1]?.id ?? accounts[0]?.id ?? '',
  );
  const [occurredAt, setOccurredAt] = React.useState<string>(
    (tx?.occurredAt ?? defaultDate ?? todayISO()).slice(0, 10),
  );
  const [note, setNote] = React.useState<string>(
    tx?.note ?? template?.note ?? (relatedTx ? `${relatedTx.note || ''} 退款`.trim() : ''),
  );
  const [reimbursementStatus, setReimbursementStatus] = React.useState<ReimbursementStatus>(
    tx?.reimbursementStatus ?? (initialType === 'reimbursement' ? 'pending' : 'none'),
  );
  const [selectedTagIds, setSelectedTagIds] = React.useState<string[]>(
    tx?.tagIds ?? tx?.tags?.map((x) => x.id) ?? template?.tagIds ?? [],
  );
  const [relatedTransactionId, setRelatedTransactionId] = React.useState<string>(
    tx?.relatedTransactionId ?? relatedTx?.id ?? '',
  );
  const [recentTxOptions, setRecentTxOptions] = React.useState<TransactionDTO[]>([]);
  const [attachments, setAttachments] = React.useState<AttachmentDTO[]>(tx?.attachments ?? []);
  const [uploadingFile, setUploadingFile] = React.useState(false);

  // Quick extras (create mode)
  const [saveAsTemplate, setSaveAsTemplate] = React.useState(false);
  const [templateName, setTemplateName] = React.useState('');
  const [alsoRecurring, setAlsoRecurring] = React.useState(false);
  const [recurringFreq, setRecurringFreq] = React.useState<RecurringFrequency>('monthly');

  // Inline quick-add member inside AA split section
  const [inlineAddMemberOpen, setInlineAddMemberOpen] = React.useState(false);
  const [inlineMemberName, setInlineMemberName] = React.useState('');
  const [addingMember, setAddingMember] = React.useState(false);

  // AA Split state — auto-enable & expand by default for new entries in multi-member ledgers when preference is enabled
  const supportsSplit = type === 'expense' || type === 'income' || type === 'refund';
  const [isSplit, setIsSplit] = React.useState<boolean>(() => {
    if (tx) return Boolean(tx.isSplit);
    if (relatedTx?.isSplit) return true;
    const initialSupports =
      initialType === 'expense' || initialType === 'income' || initialType === 'refund';
    return initialSupports && autoExpandAAInMultiMember && isCollaborativeLedger;
  });
  const [splitMode, setSplitMode] = React.useState<SplitMode>(
    tx?.splitMode ?? sourceSplit?.mode ?? 'equal',
  );
  const [multiPayer, setMultiPayer] = React.useState<boolean>(() => {
    const existing = sourceSplit?.payers ?? [];
    return existing.length > 1;
  });
  const [singlePayerId, setSinglePayerId] = React.useState<string>(() => {
    const existing = sourceSplit?.payers ?? [];
    return existing[0]?.memberId ?? defaultPayerId;
  });
  const [multiPayerAmounts, setMultiPayerAmounts] = React.useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of sourceSplit?.payers ?? []) {
      map[p.memberId] = formatMoneyPlain(p.amountCents);
    }
    return map;
  });
  const [participantIds, setParticipantIds] = React.useState<string[]>(() => {
    const existing = sourceSplit?.participants ?? [];
    if (existing.length > 0) return existing.map((p) => p.memberId);
    return members.map((m) => m.id);
  });
  const [pctInputs, setPctInputs] = React.useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of sourceSplit?.participants ?? []) {
      if (typeof p.basisPoints === 'number') {
        map[p.memberId] = formatBasisPoints(p.basisPoints, { showPercentSign: false });
      }
    }
    return map;
  });
  const [shareInputs, setShareInputs] = React.useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of sourceSplit?.participants ?? []) {
      if (typeof p.shares === 'number') map[p.memberId] = String(p.shares);
    }
    return map;
  });
  const [exactInputs, setExactInputs] = React.useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of sourceSplit?.participants ?? []) {
      map[p.memberId] = formatMoneyPlain(p.amountCents);
    }
    return map;
  });

  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [shakeKey, setShakeKey] = React.useState(0);

  const triggerError = (msg: string) => {
    setErrorMsg(msg);
    setShakeKey((k) => k + 1);
  };

  React.useEffect(() => {
    if (!tx || !activeLedgerId) return;
    if (!tx.attachmentIds || tx.attachmentIds.length === 0) return;
    api
      .listAttachments(activeLedgerId, tx.id)
      .then((list) => setAttachments(list))
      .catch(() => undefined);
  }, [tx, activeLedgerId]);

  React.useEffect(() => {
    if (!singlePayerId && defaultPayerId) setSinglePayerId(defaultPayerId);
    if (participantIds.length === 0 && members.length > 0) {
      setParticipantIds(members.map((m) => m.id));
    }
  }, [members, singlePayerId, defaultPayerId, participantIds.length]);

  React.useEffect(() => {
    if (!accountId && accounts[0]) setAccountId(accounts[0].id);
    if (!fromAccountId && accounts[0]) setFromAccountId(accounts[0].id);
    if (!toAccountId && (accounts[1] || accounts[0])) {
      setToAccountId((accounts[1] ?? accounts[0]).id);
    }
  }, [accounts, accountId, fromAccountId, toAccountId]);

  React.useEffect(() => {
    if (type !== 'refund' || !activeLedgerId) return;
    api
      .listTransactions(activeLedgerId, { pageSize: 30 })
      .then((res) => setRecentTxOptions(res.transactions.filter((item) => item.type === 'expense')))
      .catch(() => undefined);
  }, [type, activeLedgerId]);

  const categoryKind: 'expense' | 'income' = type === 'income' || type === 'refund' ? 'income' : 'expense';
  const filteredCategories = React.useMemo(
    () => categories.filter((c) => c.type === categoryKind),
    [categories, categoryKind],
  );

  React.useEffect(() => {
    if (type === 'transfer') return;
    if (categoryId && filteredCategories.some((c) => c.id === categoryId)) return;
    if (type === 'refund') {
      const refundCat = filteredCategories.find(
        (c) => c.name.includes('退款') || c.name.toLowerCase().includes('refund'),
      );
      if (refundCat) {
        setCategoryId(refundCat.id);
        return;
      }
    }
    if (filteredCategories[0]) setCategoryId(filteredCategories[0].id);
  }, [type, categoryId, filteredCategories]);

  const handleApplyTemplate = (tplId: string) => {
    const tpl = templates.find((item) => item.id === tplId);
    if (!tpl) return;
    setType(tpl.type);
    if (tpl.amountCents && tpl.amountCents > 0) setAmountInput(formatMoneyPlain(tpl.amountCents));
    if (tpl.categoryId) setCategoryId(tpl.categoryId);
    if (tpl.accountId) {
      setAccountId(tpl.accountId);
      setFromAccountId(tpl.accountId);
    }
    if (tpl.toAccountId) setToAccountId(tpl.toAccountId);
    setNote(tpl.note ?? '');
    if (tpl.tagIds) setSelectedTagIds(tpl.tagIds);
    if (tpl.isSplit) setIsSplit(true);
  };

  const handleLinkRefundTx = (origId: string) => {
    setRelatedTransactionId(origId);
    const orig =
      relatedTx?.id === origId ? relatedTx : recentTxOptions.find((item) => item.id === origId);
    if (!orig) return;
    if (!amountInput) setAmountInput(formatMoneyPlain(orig.amountCents));
    if (orig.isSplit && orig.splitResult) {
      setIsSplit(true);
      const origPayers = orig.splitResult.payers;
      const origParts = orig.splitResult.participants;
      if (origPayers.length === 1) {
        setMultiPayer(false);
        setSinglePayerId(origPayers[0].memberId);
      } else if (origPayers.length > 1) {
        setMultiPayer(true);
        const nextPayers: Record<string, string> = {};
        for (const p of origPayers) nextPayers[p.memberId] = formatMoneyPlain(p.amountCents);
        setMultiPayerAmounts(nextPayers);
      }
      if (origParts.length > 0) {
        setSplitMode('shares');
        setParticipantIds(origParts.map((p) => p.memberId));
        const nextShares: Record<string, string> = {};
        for (const p of origParts) {
          nextShares[p.memberId] = String(p.amountCents);
        }
        setShareInputs(nextShares);
      }
    }
  };

  const handleInlineAddMember = async () => {
    if (!activeLedgerId || !inlineMemberName.trim()) return;
    setAddingMember(true);
    try {
      const created = await api.addVirtualMember(activeLedgerId, {
        displayName: inlineMemberName.trim(),
        role: 'editor',
      });
      await refreshLedgerMeta();
      setParticipantIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
      setInlineMemberName('');
      setInlineAddMemberOpen(false);
      pushToast(created.displayName, 'jade');
    } catch (err) {
      triggerError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setAddingMember(false);
    }
  };

  const amountCents = parseYuanStringToCents(amountInput) ?? 0;

  const computedPayers: SplitPayer[] = React.useMemo(() => {
    if (!isSplit || !supportsSplit) return [];
    if (!multiPayer) {
      return singlePayerId && amountCents > 0
        ? [{ memberId: singlePayerId, amountCents }]
        : [];
    }
    return members
      .map((m) => ({
        memberId: m.id,
        amountCents: parseYuanStringToCents(multiPayerAmounts[m.id] ?? '') ?? 0,
      }))
      .filter((p) => p.amountCents > 0);
  }, [isSplit, supportsSplit, multiPayer, singlePayerId, amountCents, members, multiPayerAmounts]);

  const paidSumCents = React.useMemo(
    () => computedPayers.reduce((acc, p) => acc + p.amountCents, 0),
    [computedPayers],
  );

  const computedParticipants: SplitParticipantInput[] = React.useMemo(() => {
    if (!isSplit || !supportsSplit) return [];
    return participantIds.map((memberId) => {
      if (splitMode === 'percentage') {
        const raw = (pctInputs[memberId] ?? '').trim();
        let bps = 0;
        if (raw.length > 0) {
          try {
            bps = parsePercentToBasisPoints(raw);
          } catch {
            bps = 0;
          }
        }
        return { memberId, basisPoints: bps };
      }
      if (splitMode === 'shares') {
        const rawText = (shareInputs[memberId] ?? '1').trim();
        if (!/^\d+$/.test(rawText)) return { memberId, shares: 0 };
        const shares = Number.parseInt(rawText, 10);
        return { memberId, shares: Number.isSafeInteger(shares) && shares >= 0 ? shares : 0 };
      }
      if (splitMode === 'exact') {
        const cents = parseYuanStringToCents(exactInputs[memberId] ?? '') ?? 0;
        return { memberId, exactCents: cents };
      }
      return { memberId };
    });
  }, [isSplit, supportsSplit, participantIds, splitMode, pctInputs, shareInputs, exactInputs]);

  const splitKind: SplitDirection = type === 'income' || type === 'refund' ? 'income' : 'expense';

  const splitPreview = React.useMemo(() => {
    if (!isSplit || !supportsSplit || amountCents <= 0) return null;
    if (paidSumCents !== amountCents) return null;
    return previewSplit({
      kind: splitKind,
      totalCents: amountCents,
      mode: splitMode,
      payers: computedPayers.map((p) => ({ memberId: p.memberId, paidCents: p.amountCents })),
      participants: computedParticipants,
    });
  }, [
    isSplit,
    supportsSplit,
    amountCents,
    paidSumCents,
    splitKind,
    splitMode,
    computedPayers,
    computedParticipants,
  ]);

  const pctTotalBps = React.useMemo(
    () => computedParticipants.reduce((acc, p) => acc + (p.basisPoints ?? 0), 0),
    [computedParticipants],
  );
  const exactTotalCents = React.useMemo(
    () => computedParticipants.reduce((acc, p) => acc + (p.exactCents ?? 0), 0),
    [computedParticipants],
  );

  const memberName = (id: string) => members.find((m) => m.id === id)?.displayName ?? id;

  const handleToggleParticipant = (memberId: string) => {
    setParticipantIds((prev) => {
      if (prev.includes(memberId)) {
        if (prev.length <= 1) return prev;
        return prev.filter((id) => id !== memberId);
      }
      return [...prev, memberId];
    });
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeLedgerId) return;
    setUploadingFile(true);
    setErrorMsg(null);
    try {
      const dataBase64 = await readFileAsBase64(file);
      const uploaded = await api.uploadAttachment(activeLedgerId, {
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataBase64,
        transactionId: tx?.id,
      });
      setAttachments((prev) => [...prev, uploaded]);
    } catch (err) {
      triggerError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLedgerId) return;
    setErrorMsg(null);

    if (amountCents <= 0) {
      triggerError(t.common.amount);
      return;
    }

    if (isSplit && supportsSplit) {
      if (paidSumCents !== amountCents) {
        triggerError(
          formatTemplate(t.split.diffRemaining, {
            amount: formatMoney(Math.abs(amountCents - paidSumCents)),
          }),
        );
        return;
      }
      if (!splitPreview || !splitPreview.ok) {
        triggerError(splitPreview && !splitPreview.ok ? splitPreview.error : t.split.mode);
        return;
      }
    }

    const payload: TransactionUpsertPayload = {
      type,
      amountCents,
      occurredAt,
      note: note.trim(),
      tagIds: selectedTagIds,
      attachmentIds: attachments.map((a) => a.id),
      reimbursementStatus,
      isSplit: supportsSplit && isSplit,
    };

    if (type === 'transfer') {
      payload.accountId = fromAccountId || null;
      payload.fromAccountId = fromAccountId || null;
      payload.toAccountId = toAccountId || null;
    } else {
      payload.categoryId = categoryId || null;
      payload.accountId = accountId || null;
    }

    if (type === 'refund' && relatedTransactionId) {
      payload.relatedTransactionId = relatedTransactionId;
    }

    if (supportsSplit && isSplit) {
      payload.splitMode = splitMode;
      payload.splitDirection = splitKind;
      payload.payers = computedPayers;
      payload.participants = computedParticipants;
    }

    setSubmitting(true);
    try {
      if (isEdit && tx) {
        await api.updateTransaction(activeLedgerId, tx.id, payload);
      } else {
        await api.createTransaction(activeLedgerId, payload);
        if (saveAsTemplate && templateName.trim()) {
          await api.createTemplate(activeLedgerId, {
            name: templateName.trim(),
            type,
            amountCents,
            categoryId: payload.categoryId,
            accountId: payload.accountId,
            note: payload.note,
            tagIds: selectedTagIds,
          });
        }
        if (alsoRecurring) {
          await api.createRecurring(activeLedgerId, {
            name: note.trim() || categories.find((c) => c.id === categoryId)?.name || t.tx.types[type],
            type,
            amountCents,
            categoryId: payload.categoryId,
            accountId: payload.accountId,
            frequency: recurringFreq,
            nextRunDate: occurredAt,
            note: payload.note,
          });
        }
      }
      await refreshLedgerMeta();
      bumpRevision();
      pushToast(isEdit ? t.common.save : t.tx.newRecord, 'jade');
      onClose();
    } catch (err) {
      triggerError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!activeLedgerId || !tx) return;
    setSubmitting(true);
    try {
      await api.deleteTransaction(activeLedgerId, tx.id);
      bumpRevision();
      pushToast(t.common.delete, 'neutral');
      onClose();
    } catch (err) {
      triggerError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex h-full flex-col bg-card">
      {/* Header */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-gray-6 bg-rail px-4">
        <span className="text-base font-semibold text-gray-12">
          {isEdit ? t.tx.editRecord : t.tx.newRecord}
        </span>
        <div className="flex items-center gap-1.5">
          {isEdit && tx && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => openReceiptModal(tx)}
              data-testid="editor-print-receipt-btn"
            >
              <Printer className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{t.tx.printReceipt}</span>
            </Button>
          )}
          {!isSimple && !isEdit && templates.length > 0 && (
            <Select onValueChange={handleApplyTemplate}>
              <SelectTrigger className="h-7 w-[124px] text-xs">
                <SelectValue placeholder={t.tx.applyTemplate} />
              </SelectTrigger>
              <SelectContent>
                {templates.map((tpl) => (
                  <SelectItem key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button variant="ghost" size="iconSm" onClick={onClose} aria-label={t.common.close}>
            <X className="h-4 w-4" strokeWidth={1.6} />
          </Button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* Transaction Types (Simple Mode shows only Expense | Income for 5-second recording) */}
        <SegmentedControl
          value={type}
          onChange={(next) => {
            setType(next);
            if (next === 'refund' && !isEdit) {
              const refundCat = categories.find(
                (c) =>
                  c.type === 'income' &&
                  (c.name.includes('退款') || c.name.toLowerCase().includes('refund')),
              );
              if (refundCat) setCategoryId(refundCat.id);
            }
            if (next === 'reimbursement' && reimbursementStatus === 'none') {
              setReimbursementStatus('pending');
            }
            if (next === 'transfer' || next === 'reimbursement') {
              setIsSplit(false);
            } else if (!isEdit && autoExpandAAInMultiMember && isCollaborativeLedger) {
              setIsSplit(true);
            }
          }}
          layoutId="tx-type-seg"
          size="sm"
          className="w-full"
          options={(isSimple && (!isEdit || type === 'expense' || type === 'income')
            ? (['expense', 'income'] as TransactionType[])
            : TX_TYPES
          ).map((item) => ({ value: item, label: t.tx.types[item] }))}
        />

        {/* Amount + Date row */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-gray-11">{t.common.amount}</label>
            <div className="relative">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-base font-medium text-gray-11">
                ¥
              </span>
              <Input
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                inputMode="decimal"
                placeholder="0.00"
                className="money-num pl-7 text-right font-semibold"
                autoFocus
                data-testid="tx-amount-input"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-gray-11">{t.tx.occurredAt}</label>
            <DatePicker
              value={occurredAt}
              onChange={setOccurredAt}
              align="end"
              aria-label={t.tx.occurredAt}
              data-testid="tx-date-input"
            />
          </div>
        </div>

        {/* Category & Account OR Transfer From/To Accounts */}
        {type === 'transfer' ? (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-11">{t.tx.fromAccount}</label>
              <Select value={fromAccountId} onValueChange={setFromAccountId}>
                <SelectTrigger>
                  <SelectValue placeholder={t.tx.fromAccount} />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-11">{t.tx.toAccount}</label>
              <Select value={toAccountId} onValueChange={setToAccountId}>
                <SelectTrigger>
                  <SelectValue placeholder={t.tx.toAccount} />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        ) : (
          <div className={cn('grid gap-3', isSimple ? 'grid-cols-1' : 'grid-cols-2')}>
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-11">{t.tx.category}</label>
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger data-testid="tx-category-select">
                  <SelectValue placeholder={t.tx.category} />
                </SelectTrigger>
                <SelectContent>
                  {filteredCategories.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {!isSimple && (
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-11">{t.tx.account}</label>
                <Select value={accountId} onValueChange={setAccountId}>
                  <SelectTrigger data-testid="tx-account-select">
                    <SelectValue placeholder={t.tx.account} />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        )}

        {/* Refund link to original tx */}
        {!isSimple && type === 'refund' && (
          <div className="space-y-1">
            <label className="text-xs font-medium text-gray-11">{t.tx.relatedTx}</label>
            <Select
              value={relatedTransactionId || '__none__'}
              onValueChange={(v) => handleLinkRefundTx(v === '__none__' ? '' : v)}
            >
              <SelectTrigger>
                <SelectValue placeholder={t.tx.noRelatedTx} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">{t.tx.noRelatedTx}</SelectItem>
                {recentTxOptions.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {`${item.occurredAt.slice(0, 10)} ${item.note || item.categoryName || ''} ${formatMoney(item.amountCents)}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Reimbursement status */}
        {!isSimple && (type === 'reimbursement' || type === 'expense') && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-gray-11">{t.tx.batchReimbursement}</span>
            <SegmentedControl
              value={reimbursementStatus}
              onChange={setReimbursementStatus}
              layoutId="tx-reimb-seg"
              size="sm"
              options={[
                { value: 'none', label: t.tx.reimbursementStatus.none },
                { value: 'pending', label: t.tx.reimbursementStatus.pending },
                { value: 'reimbursed', label: t.tx.reimbursementStatus.reimbursed },
              ]}
            />
          </div>
        )}

        {/* Note */}
        <div className="space-y-1">
          <label className="text-xs font-medium text-gray-11">{t.common.note}</label>
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t.common.note}
            data-testid="tx-note-input"
          />
        </div>

        {/* Tags */}
        {!isSimple && tags.length > 0 && (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-gray-11">{t.tx.tags}</label>
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => {
                const active = selectedTagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() =>
                      setSelectedTagIds((prev) =>
                        active ? prev.filter((id) => id !== tag.id) : [...prev, tag.id],
                      )
                    }
                    className={cn(
                      't-btn rounded-[4px] border px-2 py-0.5 text-xs font-medium',
                      active
                        ? 'border-gray-12 bg-gray-12 text-gray-1'
                        : 'border-gray-6 bg-well text-gray-11 hover:bg-gray-4 hover:text-gray-12',
                    )}
                  >
                    #{tag.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Attachment */}
        {!isSimple && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-gray-11">{t.tx.attachment}</label>
            <label className="t-btn inline-flex cursor-pointer items-center gap-1 rounded-[6px] border border-gray-6 bg-card px-2 py-1 text-xs font-medium text-gray-12 hover:bg-gray-3">
              <Upload className="h-3.5 w-3.5 text-gray-11" strokeWidth={1.5} />
              <span>{uploadingFile ? t.common.loading : t.tx.uploadAttachment}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                onChange={handleUploadFile}
                className="hidden"
                disabled={uploadingFile}
              />
            </label>
          </div>
          {attachments.length > 0 && (
            <div className="space-y-1.5">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center justify-between gap-2 rounded-[6px] border border-gray-6 bg-well px-2.5 py-1.5"
                >
                  <a
                    href={activeLedgerId ? api.attachmentUrl(activeLedgerId, att.id) : '#'}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-w-0 items-center gap-1.5 text-xs text-gray-12 hover:underline"
                  >
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-gray-11" strokeWidth={1.5} />
                    <span className="truncate">{att.filename}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                    className="rounded-[4px] p-0.5 text-gray-11 hover:bg-gray-4 hover:text-crimson-11"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        )}

        {/* AA SPLIT PANEL (auto-enabled for >=2 member / collaborative ledgers!) */}
        {supportsSplit && members.length > 0 && (
          <div className="rounded-[8px] border border-gray-6 bg-rail p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Users className="h-4 w-4 text-gray-11" strokeWidth={1.5} />
                <span className="text-base font-medium text-gray-12">{t.split.enableAA}</span>
              </div>
              <Switch
                checked={isSplit}
                onCheckedChange={setIsSplit}
                data-testid="tx-split-switch"
              />
            </div>

            <SmoothCollapse open={isSplit}>
              <div className="mt-3 space-y-3">
                <Separator />

                {/* Payers / Receivers */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-11">
                      {splitKind === 'expense' ? t.split.payers : t.split.receivers}
                    </span>
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-gray-11">
                      <Checkbox
                        checked={multiPayer}
                        onCheckedChange={(v) => {
                          const next = v === true;
                          setMultiPayer(next);
                          if (next && singlePayerId && !multiPayerAmounts[singlePayerId] && amountCents > 0) {
                            setMultiPayerAmounts({ [singlePayerId]: formatMoneyPlain(amountCents) });
                          }
                        }}
                        data-testid="split-multipayer-checkbox"
                      />
                      <span>{splitKind === 'expense' ? t.split.multiPayer : t.split.multiReceiver}</span>
                    </label>
                  </div>

                  {!multiPayer ? (
                    <Select value={singlePayerId} onValueChange={setSinglePayerId}>
                      <SelectTrigger data-testid="split-single-payer">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {members.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.displayName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <div className="space-y-1.5 rounded-[6px] border border-gray-6 bg-card p-2">
                      {members.map((m) => (
                        <div key={m.id} className="flex items-center justify-between gap-2">
                          <span className="truncate text-base text-gray-12">{m.displayName}</span>
                          <div className="relative w-28">
                            <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-gray-11">
                              ¥
                            </span>
                            <Input
                              value={multiPayerAmounts[m.id] ?? ''}
                              onChange={(e) =>
                                setMultiPayerAmounts((prev) => ({
                                  ...prev,
                                  [m.id]: e.target.value,
                                }))
                              }
                              inputMode="decimal"
                              placeholder="0.00"
                              className="money-num h-7 pl-5 text-right text-xs"
                              data-testid={`payer-input-${m.id}`}
                            />
                          </div>
                        </div>
                      ))}
                      <div className="flex items-center justify-between border-t border-gray-6 pt-1.5 text-xs">
                        <span className="text-gray-11">
                          {splitKind === 'expense' ? t.split.paidTotal : t.split.receivedTotal}
                        </span>
                        <span
                          className={cn(
                            'money-num font-medium',
                            paidSumCents === amountCents ? 'text-jade-11' : 'text-crimson-11',
                          )}
                        >
                          {formatMoney(paidSumCents)}
                          {amountCents > 0 && paidSumCents === amountCents
                            ? ` ${t.split.aligned}`
                            : amountCents > 0
                              ? ` ${formatTemplate(t.split.diffRemaining, {
                                  amount: formatMoney(Math.abs(amountCents - paidSumCents)),
                                })}`
                              : ''}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Split Mode selector */}
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-gray-11">{t.split.mode}</span>
                  <SegmentedControl
                    value={splitMode}
                    onChange={setSplitMode}
                    layoutId="split-mode-seg"
                    size="sm"
                    className="w-full"
                    options={SPLIT_MODES.map((m) => ({ value: m, label: t.split.modes[m] }))}
                  />
                </div>

                {/* Participants breakdown + inline + 添加成员 */}
                <div className="space-y-1.5 rounded-[6px] border border-gray-6 bg-card p-2">
                  <div className="flex items-center justify-between gap-2 pb-1 text-xs text-gray-11">
                    <span>{t.split.participants}</span>
                    <div className="flex items-center gap-2">
                      {splitMode === 'percentage' && (
                        <span
                          className={cn(
                            'money-num font-medium',
                            pctTotalBps === 10000 ? 'text-jade-11' : 'text-crimson-11',
                          )}
                        >
                          {formatTemplate(t.split.percentageTotal, {
                            pct: formatBasisPoints(pctTotalBps, { showPercentSign: false }),
                          })}
                          {pctTotalBps !== 10000 ? ` (${t.split.percentageNeed100})` : ''}
                        </span>
                      )}
                      {splitMode === 'exact' && (
                        <span
                          className={cn(
                            'money-num font-medium',
                            exactTotalCents === amountCents ? 'text-jade-11' : 'text-crimson-11',
                          )}
                        >
                          {exactTotalCents === amountCents
                            ? t.split.aligned
                            : formatTemplate(t.split.diffRemaining, {
                                amount: formatMoney(Math.abs(amountCents - exactTotalCents)),
                              })}
                        </span>
                      )}
                      {canAdmin && (
                        <button
                          type="button"
                          onClick={() => setInlineAddMemberOpen((v) => !v)}
                          className="t-btn inline-flex items-center gap-1 rounded-[4px] border border-gray-6 bg-well px-1.5 py-0.5 text-xs font-medium text-gray-12 hover:bg-gray-4"
                          data-testid="split-inline-add-member-btn"
                        >
                          <UserPlus className="h-3 w-3" strokeWidth={1.5} />
                          <span>{t.split.quickAddMember}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline quick-add member input without losing draft */}
                  <SmoothCollapse open={inlineAddMemberOpen}>
                    <div className="mb-1.5 flex items-center gap-1.5 border-b border-gray-6 pb-2">
                      <Input
                        value={inlineMemberName}
                        onChange={(e) => setInlineMemberName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleInlineAddMember();
                          }
                        }}
                        placeholder={t.ledger.memberNamePlaceholder}
                        className="h-7 flex-1 text-xs"
                        data-testid="split-inline-member-input"
                      />
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={addingMember || !inlineMemberName.trim()}
                        onClick={() => void handleInlineAddMember()}
                        data-testid="split-inline-member-confirm"
                      >
                        {t.common.add}
                      </Button>
                    </div>
                  </SmoothCollapse>

                  {members.map((m) => {
                    const included = participantIds.includes(m.id);
                    const computedShare =
                      splitPreview?.ok ? (splitPreview.sharesByMember[m.id] ?? 0) : null;
                    const isRemainderRecipient =
                      splitPreview?.ok && splitPreview.remainderRecipients.includes(m.id);

                    return (
                      <div key={m.id} className="flex items-center justify-between gap-2 py-0.5">
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                          <Checkbox
                            checked={included}
                            onCheckedChange={() => handleToggleParticipant(m.id)}
                          />
                          <span
                            className={cn(
                              'truncate text-base',
                              included ? 'text-gray-12' : 'text-gray-9',
                            )}
                          >
                            {m.displayName}
                          </span>
                          {isRemainderRecipient && <Badge variant="amber">+¥0.01</Badge>}
                        </label>

                        {included && splitMode === 'percentage' && (
                          <div className="relative w-20">
                            <Input
                              value={pctInputs[m.id] ?? ''}
                              onChange={(e) =>
                                setPctInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                              }
                              inputMode="decimal"
                              placeholder="0"
                              className="money-num h-7 pr-5 text-right text-xs"
                              data-testid={`pct-input-${m.id}`}
                            />
                            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-gray-11">
                              %
                            </span>
                          </div>
                        )}

                        {included && splitMode === 'shares' && (
                          <div className="relative w-20">
                            <Input
                              value={shareInputs[m.id] ?? '1'}
                              onChange={(e) =>
                                setShareInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                              }
                              inputMode="numeric"
                              placeholder="1"
                              className="money-num h-7 pr-6 text-right text-xs"
                              data-testid={`shares-input-${m.id}`}
                            />
                            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-gray-11">
                              {t.split.sharesUnit}
                            </span>
                          </div>
                        )}

                        {included && splitMode === 'exact' && (
                          <div className="relative w-24">
                            <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-gray-11">
                              ¥
                            </span>
                            <Input
                              value={exactInputs[m.id] ?? ''}
                              onChange={(e) =>
                                setExactInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                              }
                              inputMode="decimal"
                              placeholder="0.00"
                              className="money-num h-7 pl-5 text-right text-xs"
                              data-testid={`exact-input-${m.id}`}
                            />
                          </div>
                        )}

                        <span className="money-num w-20 text-right text-xs font-medium text-gray-12">
                          {included && computedShare !== null ? formatMoney(computedShare) : '-'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Transparent Penny Remainder Notice */}
                {splitPreview?.ok && splitPreview.remainderCents > 0 && (
                  <div
                    className="flex items-start gap-2 rounded-[6px] border border-gray-6 bg-card px-2.5 py-2 text-xs text-amber-11"
                    data-testid="split-remainder-notice"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                    <span className="money-num">
                      {formatTemplate(t.split.remainderNotice, {
                        amount: formatMoney(splitPreview.remainderCents),
                        names: splitPreview.remainderRecipients.map(memberName).join(', '),
                      })}
                    </span>
                  </div>
                )}

                {/* Live Per-Member Net Impact Preview */}
                {splitPreview?.ok && (
                  <div className="rounded-[6px] border border-gray-6 bg-card p-2 space-y-1">
                    <div className="flex items-center justify-between text-xs text-gray-11">
                      <span>{t.split.netImpact}</span>
                      <span className="inline-flex items-center gap-1 text-jade-11">
                        <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                        {t.split.aligned}
                      </span>
                    </div>
                    <div className="divide-y divide-gray-6">
                      {Object.entries(splitPreview.deltasByMember).map(([mId, delta]) => (
                        <div key={mId} className="flex items-center justify-between py-1 text-xs">
                          <span className="text-gray-12">{memberName(mId)}</span>
                          <span
                            className={cn(
                              'money-num font-medium',
                              delta > 0
                                ? 'text-jade-11'
                                : delta < 0
                                  ? 'text-crimson-11'
                                  : 'text-gray-11',
                            )}
                          >
                            {delta > 0
                              ? `${formatMoney(delta, { showSign: true })} ${t.split.receivable}`
                              : delta < 0
                                ? `${formatMoney(delta)} ${t.split.payable}`
                                : `${formatMoney(0)} ${t.split.even}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </SmoothCollapse>
          </div>
        )}

        {/* Create-mode optional save as template / recurring */}
        {!isSimple && !isEdit && (
          <div className="space-y-2 border-t border-gray-6 pt-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-11">
              <Checkbox
                checked={saveAsTemplate}
                onCheckedChange={(v) => setSaveAsTemplate(v === true)}
              />
              <span>{t.tx.saveAsTemplate}</span>
            </label>
            <SmoothCollapse open={saveAsTemplate}>
              <Input
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder={t.tx.templateName}
                className="h-7 text-xs"
              />
            </SmoothCollapse>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-11">
              <Checkbox
                checked={alsoRecurring}
                onCheckedChange={(v) => setAlsoRecurring(v === true)}
              />
              <span>{t.tx.alsoCreateRecurring}</span>
            </label>
            <SmoothCollapse open={alsoRecurring}>
              <Select
                value={recurringFreq}
                onValueChange={(v) => setRecurringFreq(v as RecurringFrequency)}
              >
                <SelectTrigger className="h-7 text-xs">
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
            </SmoothCollapse>
          </div>
        )}

        {errorMsg && (
          <div
            key={shakeKey}
            className="t-shake rounded-[6px] border border-gray-7 bg-well px-2.5 py-2 text-xs text-crimson-11"
          >
            {errorMsg}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-gray-6 bg-rail px-4 py-2.5">
        {isEdit ? (
          <Button variant="destructiveSoft" size="sm" onClick={handleDelete} disabled={submitting}>
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            {t.common.delete}
          </Button>
        ) : (
          <div />
        )}
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            {t.common.cancel}
          </Button>
          <Button variant="primary" type="submit" disabled={submitting} data-testid="tx-submit-btn">
            <TextSwap textKey={submitting ? 'saving' : 'save'}>
              {submitting ? t.common.loading : t.common.save}
            </TextSwap>
          </Button>
        </div>
      </div>
    </form>
  );
}
