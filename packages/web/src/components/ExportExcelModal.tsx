import * as React from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { api } from '../lib/api';
import { currentMonthISO, monthDateRange, shiftMonth, todayISO } from '../lib/format';
import type { TransactionType } from '../lib/types';
import { cn } from '../lib/utils';
import { useT } from '../i18n';
import { useLedgerStore } from '../store/useLedgerStore';
import { useUiStore } from '../store/useUiStore';
import { Dialog, DialogContent, DialogHeader } from './ui/dialog';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Switch } from './ui/switch';
import { DatePicker } from './ui/date-picker';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { TextSwap } from './ui/transitions';

type DatePreset = 'thisMonth' | 'lastMonth' | 'last3Months' | 'thisYear' | 'all' | 'custom';
type SheetKey = 'transactions' | 'aa' | 'settlements' | 'summary';

const ALL_TYPES: TransactionType[] = ['expense', 'income', 'transfer', 'refund', 'reimbursement'];
const ALL_SHEETS: SheetKey[] = ['transactions', 'aa', 'settlements', 'summary'];
const PRESETS: DatePreset[] = ['thisMonth', 'lastMonth', 'last3Months', 'thisYear', 'all', 'custom'];

function computePresetRange(preset: DatePreset): { startDate: string; endDate: string } {
  const curMonth = currentMonthISO();
  if (preset === 'thisMonth') {
    return monthDateRange(curMonth);
  }
  if (preset === 'lastMonth') {
    return monthDateRange(shiftMonth(curMonth, -1));
  }
  if (preset === 'last3Months') {
    const start = monthDateRange(shiftMonth(curMonth, -2)).startDate;
    const end = todayISO();
    return { startDate: start, endDate: end };
  }
  if (preset === 'thisYear') {
    const year = curMonth.slice(0, 4);
    return { startDate: `${year}-01-01`, endDate: `${year}-12-31` };
  }
  return { startDate: '', endDate: '' };
}

export function ExportExcelModal() {
  const { t } = useT();
  const open = useUiStore((s) => s.exportModalOpen);
  const setOpen = useUiStore((s) => s.setExportModalOpen);
  const pushToast = useUiStore((s) => s.pushToast);

  const activeLedgerId = useLedgerStore((s) => s.activeLedgerId);
  const ledgers = useLedgerStore((s) => s.ledgers);
  const members = useLedgerStore((s) => s.members);
  const categories = useLedgerStore((s) => s.categories);

  const [preset, setPreset] = React.useState<DatePreset>('all');
  const [startDate, setStartDate] = React.useState('');
  const [endDate, setEndDate] = React.useState('');
  const [selectedTypes, setSelectedTypes] = React.useState<TransactionType[]>(ALL_TYPES);
  const [onlySplit, setOnlySplit] = React.useState(false);
  const [memberId, setMemberId] = React.useState<string>('__all__');
  const [categoryId, setCategoryId] = React.useState<string>('__all__');
  const [selectedSheets, setSelectedSheets] = React.useState<SheetKey[]>(ALL_SHEETS);
  const [downloading, setDownloading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const activeLedger = ledgers.find((l) => l.id === activeLedgerId);

  const handleSelectPreset = (next: DatePreset) => {
    setPreset(next);
    if (next !== 'custom') {
      const range = computePresetRange(next);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
    }
  };

  const toggleType = (tp: TransactionType) => {
    setSelectedTypes((prev) => {
      if (prev.includes(tp)) {
        if (prev.length <= 1) return prev;
        return prev.filter((x) => x !== tp);
      }
      return [...prev, tp];
    });
  };

  const toggleSheet = (sh: SheetKey) => {
    setSelectedSheets((prev) => {
      if (prev.includes(sh)) {
        if (prev.length <= 1) return prev;
        return prev.filter((x) => x !== sh);
      }
      return [...prev, sh];
    });
  };

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLedgerId) return;
    setDownloading(true);
    setErrorMsg(null);
    try {
      await api.downloadExport(activeLedgerId, 'xlsx', activeLedger?.name ?? 'ledger', {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        types: selectedTypes,
        onlySplit,
        memberId: memberId === '__all__' ? undefined : memberId,
        categoryId: categoryId === '__all__' ? undefined : categoryId,
        sheets: selectedSheets,
      });
      pushToast(t.exportModal.success, 'jade');
      setOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="md" data-testid="export-excel-modal">
        <DialogHeader title={t.exportModal.title} onClose={() => setOpen(false)} />

        <form onSubmit={handleExport} className="space-y-4 overflow-y-auto p-4">
          {/* Date Range Presets */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-gray-11">{t.exportModal.dateRange}</label>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => {
                const active = preset === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handleSelectPreset(p)}
                    className={cn(
                      't-btn rounded-[6px] border px-2.5 py-1 text-xs font-medium',
                      active
                        ? 'border-gray-12 bg-gray-12 text-gray-1'
                        : 'border-gray-6 bg-well text-gray-11 hover:bg-gray-4 hover:text-gray-12',
                    )}
                    data-testid={`export-preset-${p}`}
                  >
                    {t.exportModal.presets[p]}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-xs text-gray-11">{t.tx.startDate}</label>
                <DatePicker
                  value={startDate}
                  onChange={(val) => {
                    setPreset('custom');
                    setStartDate(val);
                  }}
                  clearable
                  placeholder={t.tx.startDate}
                  data-testid="export-start-date"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-gray-11">{t.tx.endDate}</label>
                <DatePicker
                  value={endDate}
                  onChange={(val) => {
                    setPreset('custom');
                    setEndDate(val);
                  }}
                  clearable
                  placeholder={t.tx.endDate}
                  align="end"
                  data-testid="export-end-date"
                />
              </div>
            </div>
          </div>

          {/* Transaction Types */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-gray-11">{t.exportModal.types}</label>
            <div className="flex flex-wrap gap-3">
              {ALL_TYPES.map((tp) => (
                <label
                  key={tp}
                  className="flex cursor-pointer items-center gap-1.5 text-base text-gray-12"
                >
                  <Checkbox
                    checked={selectedTypes.includes(tp)}
                    onCheckedChange={() => toggleType(tp)}
                    data-testid={`export-type-${tp}`}
                  />
                  <span>{t.tx.types[tp]}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Only Split toggle */}
          <div className="flex items-center justify-between rounded-[7px] border border-gray-6 bg-well px-3 py-2">
            <span className="text-base font-medium text-gray-12">{t.exportModal.onlySplit}</span>
            <Switch
              checked={onlySplit}
              onCheckedChange={setOnlySplit}
              data-testid="export-only-split"
            />
          </div>

          {/* Optional Member & Category Filters */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-11">{t.exportModal.memberFilter}</label>
              <Select value={memberId} onValueChange={setMemberId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">{t.common.all}</SelectItem>
                  {members.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.displayName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-11">
                {t.exportModal.categoryFilter}
              </label>
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">{t.common.all}</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Sheets Selection */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-gray-11">{t.exportModal.sheets}</label>
            <div className="grid grid-cols-2 gap-2 rounded-[7px] border border-gray-6 bg-rail p-2.5">
              {ALL_SHEETS.map((sh) => (
                <label
                  key={sh}
                  className="flex cursor-pointer items-center gap-2 text-base text-gray-12"
                >
                  <Checkbox
                    checked={selectedSheets.includes(sh)}
                    onCheckedChange={() => toggleSheet(sh)}
                    data-testid={`export-sheet-${sh}`}
                  />
                  <span>{t.exportModal.sheetNames[sh]}</span>
                </label>
              ))}
            </div>
          </div>

          {errorMsg && (
            <div className="t-shake rounded-[6px] border border-gray-7 bg-well px-2.5 py-1.5 text-xs text-crimson-11">
              {errorMsg}
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex justify-end gap-2 border-t border-gray-6 pt-3">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={downloading}>
              {t.common.cancel}
            </Button>
            <Button
              variant="primary"
              type="submit"
              disabled={downloading}
              data-testid="export-excel-submit"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.6} />
              <TextSwap textKey={downloading ? 'downloading' : 'ready'}>
                {downloading ? t.exportModal.downloading : t.exportModal.downloadAction}
              </TextSwap>
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
