import { create } from 'zustand';
import { currentMonthISO, currentYearNumber, todayISO } from '../lib/format';
import type {
  QuickTemplateDTO,
  TransactionDTO,
  TransactionType,
} from '../lib/types';

export type PrimaryDomain = 'ledger' | 'aa' | 'collaboration' | 'settings';

export type LedgerSubPage =
  | 'overview'
  | 'transactions'
  | 'calendar'
  | 'aa-only'
  | 'pending-reimbursement';

export type AASubPage =
  | 'balances'
  | 'simplified'
  | 'pairwise'
  | 'split-bills'
  | 'settlements';

export type CollaborationSubPage = 'members' | 'invites' | 'audit';

export type SettingsSubPage =
  | 'categories'
  | 'accounts'
  | 'tags'
  | 'recurring'
  | 'templates'
  | 'export'
  | 'preferences'
  | 'ai'
  | 'guide';

export type InterfaceMode = 'full' | 'simple';
export type SimpleTab = 'transactions' | 'aa' | 'settings';
export type DashboardPeriodMode = 'month' | 'year' | 'all';
export type CalendarViewMode = 'month' | 'year';

export type DomainSubPageMap = {
  ledger: LedgerSubPage;
  aa: AASubPage;
  collaboration: CollaborationSubPage;
  settings: SettingsSubPage;
};

export type AnySubPage = DomainSubPageMap[PrimaryDomain];

export type ThemeMode = 'light' | 'dark' | 'system';
export type Locale = 'zh-CN' | 'en-US';

export type RightPaneState =
  | null
  | {
      kind: 'tx-editor';
      tx?: TransactionDTO;
      defaultDate?: string;
      defaultType?: TransactionType;
      template?: QuickTemplateDTO;
      relatedTx?: TransactionDTO;
    }
  | {
      kind: 'member-trace';
      memberId: string;
    };

export interface SettlementModalTarget {
  fromMemberId: string;
  toMemberId: string;
  suggestedAmountCents: number;
  partial?: boolean;
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'neutral' | 'jade' | 'crimson' | 'amber';
}

const THEME_KEY = 'bookisle_theme';
const LOCALE_KEY = 'bookisle_locale';
const AUTO_AA_KEY = 'bookisle_auto_expand_aa';
const INTERFACE_MODE_KEY = 'bookisle_interface_mode';
const LEDGER_ORDER_KEY = 'bookisle_ledger_order';
const CATEGORY_ORDER_KEY = 'bookisle_category_order';
const TEMPLATE_ORDER_KEY = 'bookisle_template_order';
const PERIOD_STORAGE_KEY = 'bookisle_period_state';

function readInitialInterfaceMode(): InterfaceMode {
  try {
    const saved = localStorage.getItem(INTERFACE_MODE_KEY);
    if (saved === 'simple' || saved === 'full') return saved;
  } catch {
    // ignore
  }
  return 'full';
}

interface PersistedPeriodState {
  dashboardPeriodMode: DashboardPeriodMode;
  calendarViewMode: CalendarViewMode;
  selectedMonth: string;
  selectedYear: number;
  selectedCalendarDate: string;
}

function readInitialPeriodState(): PersistedPeriodState {
  const defaults: PersistedPeriodState = {
    dashboardPeriodMode: 'month',
    calendarViewMode: 'month',
    selectedMonth: currentMonthISO(),
    selectedYear: currentYearNumber(),
    selectedCalendarDate: todayISO(),
  };
  try {
    const raw = sessionStorage.getItem(PERIOD_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersistedPeriodState>;
    const dashboardPeriodMode: DashboardPeriodMode =
      parsed.dashboardPeriodMode === 'year' ||
      parsed.dashboardPeriodMode === 'all' ||
      parsed.dashboardPeriodMode === 'month'
        ? parsed.dashboardPeriodMode
        : defaults.dashboardPeriodMode;
    const calendarViewMode: CalendarViewMode =
      parsed.calendarViewMode === 'year' || parsed.calendarViewMode === 'month'
        ? parsed.calendarViewMode
        : defaults.calendarViewMode;
    const selectedMonth =
      typeof parsed.selectedMonth === 'string' && /^\d{4}-\d{2}$/.test(parsed.selectedMonth)
        ? parsed.selectedMonth
        : defaults.selectedMonth;
    const selectedYear =
      typeof parsed.selectedYear === 'number' &&
      Number.isInteger(parsed.selectedYear) &&
      parsed.selectedYear >= 1970 &&
      parsed.selectedYear <= 2100
        ? parsed.selectedYear
        : defaults.selectedYear;
    const selectedCalendarDate =
      typeof parsed.selectedCalendarDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(parsed.selectedCalendarDate)
        ? parsed.selectedCalendarDate
        : defaults.selectedCalendarDate;
    return {
      dashboardPeriodMode,
      calendarViewMode,
      selectedMonth,
      selectedYear,
      selectedCalendarDate,
    };
  } catch {
    return defaults;
  }
}

function writePeriodState(state: PersistedPeriodState) {
  try {
    sessionStorage.setItem(PERIOD_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

function readInitialLocale(): Locale {
  try {
    const saved = localStorage.getItem(LOCALE_KEY);
    if (saved === 'en-US' || saved === 'zh-CN') return saved;
  } catch {
    // ignore
  }
  return 'zh-CN';
}

function readInitialAutoAA(): boolean {
  try {
    const saved = localStorage.getItem(AUTO_AA_KEY);
    if (saved === 'false') return false;
    if (saved === 'true') return true;
  } catch {
    // ignore
  }
  return true;
}

export function resolveEffectiveTheme(theme: ThemeMode): 'light' | 'dark' {
  if (theme === 'dark') return 'dark';
  if (theme === 'light') return 'light';
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyThemeToDom(theme: ThemeMode) {
  if (typeof document === 'undefined') return;
  const resolved = resolveEffectiveTheme(theme);
  document.documentElement.classList.toggle('dark', resolved === 'dark');
}

export function applyLocaleToDom(locale: Locale) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
}

interface UiState {
  interfaceMode: InterfaceMode;
  simpleTab: SimpleTab;
  activeDomain: PrimaryDomain;
  domainSubPages: DomainSubPageMap;
  dashboardPeriodMode: DashboardPeriodMode;
  calendarViewMode: CalendarViewMode;
  selectedMonth: string;
  selectedYear: number;
  selectedCalendarDate: string;
  theme: ThemeMode;
  locale: Locale;
  autoExpandAAInMultiMember: boolean;
  rightPane: RightPaneState;
  createLedgerOpen: boolean;
  exportModalOpen: boolean;
  profileModalOpen: boolean;
  receiptTx: TransactionDTO | null;
  globalSearchQuery: string;
  settlementTarget: SettlementModalTarget | null;
  ledgerOrder: string[];
  categoryOrder: Record<string, string[]>;
  templateOrder: Record<string, string[]>;
  batchMode: boolean;
  selectedTxIds: string[];
  toasts: ToastItem[];

  setInterfaceMode: (mode: InterfaceMode) => void;
  toggleInterfaceMode: () => void;
  setSimpleTab: (tab: SimpleTab) => void;
  setActiveDomain: (domain: PrimaryDomain) => void;
  navigate: <D extends PrimaryDomain>(domain: D, subPage: DomainSubPageMap[D]) => void;
  setDashboardPeriodMode: (mode: DashboardPeriodMode) => void;
  setCalendarViewMode: (mode: CalendarViewMode) => void;
  setSelectedMonth: (month: string) => void;
  setSelectedYear: (year: number) => void;
  setSelectedCalendarDate: (date: string) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  setAutoExpandAAInMultiMember: (enabled: boolean) => void;
  openTxEditor: (opts?: Omit<Extract<RightPaneState, { kind: 'tx-editor' }>, 'kind'>) => void;
  openMemberTrace: (memberId: string) => void;
  closeRightPane: () => void;
  setCreateLedgerOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  setProfileModalOpen: (open: boolean) => void;
  openReceiptModal: (tx: TransactionDTO) => void;
  closeReceiptModal: () => void;
  setGlobalSearchQuery: (q: string) => void;
  openSettlementModal: (target: SettlementModalTarget) => void;
  closeSettlementModal: () => void;
  setLedgerOrder: (ids: string[]) => void;
  setCategoryOrder: (ledgerId: string, ids: string[]) => void;
  setTemplateOrder: (ledgerId: string, ids: string[]) => void;
  setBatchMode: (enabled: boolean) => void;
  toggleSelectTx: (id: string) => void;
  setSelectedTxIds: (ids: string[]) => void;
  clearSelection: () => void;
  pushToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
}

const initialTheme = readInitialTheme();
const initialLocale = readInitialLocale();
const initialAutoAA = readInitialAutoAA();
const initialInterfaceMode = readInitialInterfaceMode();
const initialPeriod = readInitialPeriodState();
applyThemeToDom(initialTheme);
applyLocaleToDom(initialLocale);

export const useUiStore = create<UiState>((set, get) => ({
  interfaceMode: initialInterfaceMode,
  simpleTab: 'transactions',
  activeDomain: 'ledger',
  domainSubPages: {
    ledger: 'overview',
    aa: 'balances',
    collaboration: 'members',
    settings: 'categories',
  },
  dashboardPeriodMode: initialPeriod.dashboardPeriodMode,
  calendarViewMode: initialPeriod.calendarViewMode,
  selectedMonth: initialPeriod.selectedMonth,
  selectedYear: initialPeriod.selectedYear,
  selectedCalendarDate: initialPeriod.selectedCalendarDate,
  theme: initialTheme,
  locale: initialLocale,
  autoExpandAAInMultiMember: initialAutoAA,
  rightPane: null,
  createLedgerOpen: false,
  exportModalOpen: false,
  profileModalOpen: false,
  receiptTx: null,
  globalSearchQuery: '',
  settlementTarget: null,
  ledgerOrder: readStorage<string[]>(LEDGER_ORDER_KEY, []),
  categoryOrder: readStorage<Record<string, string[]>>(CATEGORY_ORDER_KEY, {}),
  templateOrder: readStorage<Record<string, string[]>>(TEMPLATE_ORDER_KEY, {}),
  batchMode: false,
  selectedTxIds: [],
  toasts: [],

  setInterfaceMode: (interfaceMode) => {
    try {
      localStorage.setItem(INTERFACE_MODE_KEY, interfaceMode);
    } catch {
      // ignore
    }
    set({ interfaceMode, batchMode: false, selectedTxIds: [] });
  },

  toggleInterfaceMode: () => {
    const next: InterfaceMode = get().interfaceMode === 'full' ? 'simple' : 'full';
    get().setInterfaceMode(next);
  },

  setSimpleTab: (simpleTab) => set({ simpleTab, batchMode: false, selectedTxIds: [] }),

  setActiveDomain: (activeDomain) => set({ activeDomain, batchMode: false, selectedTxIds: [] }),

  navigate: (domain, subPage) =>
    set((s) => ({
      activeDomain: domain,
      domainSubPages: { ...s.domainSubPages, [domain]: subPage },
      batchMode: false,
      selectedTxIds: [],
    })),

  setDashboardPeriodMode: (dashboardPeriodMode) => {
    const s = get();
    writePeriodState({
      dashboardPeriodMode,
      calendarViewMode: s.calendarViewMode,
      selectedMonth: s.selectedMonth,
      selectedYear: s.selectedYear,
      selectedCalendarDate: s.selectedCalendarDate,
    });
    set({ dashboardPeriodMode });
  },

  setCalendarViewMode: (calendarViewMode) => {
    const s = get();
    writePeriodState({
      dashboardPeriodMode: s.dashboardPeriodMode,
      calendarViewMode,
      selectedMonth: s.selectedMonth,
      selectedYear: s.selectedYear,
      selectedCalendarDate: s.selectedCalendarDate,
    });
    set({ calendarViewMode });
  },

  setSelectedMonth: (selectedMonth) => {
    const s = get();
    const parsedYear = Number.parseInt(selectedMonth.slice(0, 4), 10);
    const nextYear = Number.isFinite(parsedYear) ? parsedYear : s.selectedYear;
    const today = todayISO();
    const nextCalDate = s.selectedCalendarDate.startsWith(selectedMonth)
      ? s.selectedCalendarDate
      : today.startsWith(selectedMonth)
        ? today
        : `${selectedMonth}-01`;
    writePeriodState({
      dashboardPeriodMode: s.dashboardPeriodMode,
      calendarViewMode: s.calendarViewMode,
      selectedMonth,
      selectedYear: nextYear,
      selectedCalendarDate: nextCalDate,
    });
    set({ selectedMonth, selectedYear: nextYear, selectedCalendarDate: nextCalDate });
  },

  setSelectedYear: (selectedYear) => {
    const s = get();
    writePeriodState({
      dashboardPeriodMode: s.dashboardPeriodMode,
      calendarViewMode: s.calendarViewMode,
      selectedMonth: s.selectedMonth,
      selectedYear,
      selectedCalendarDate: s.selectedCalendarDate,
    });
    set({ selectedYear });
  },

  setSelectedCalendarDate: (selectedCalendarDate) => {
    const s = get();
    const nextMonth = /^\d{4}-\d{2}-\d{2}$/.test(selectedCalendarDate)
      ? selectedCalendarDate.slice(0, 7)
      : s.selectedMonth;
    const parsedYear = Number.parseInt(nextMonth.slice(0, 4), 10);
    const nextYear = Number.isFinite(parsedYear) ? parsedYear : s.selectedYear;
    writePeriodState({
      dashboardPeriodMode: s.dashboardPeriodMode,
      calendarViewMode: s.calendarViewMode,
      selectedMonth: nextMonth,
      selectedYear: nextYear,
      selectedCalendarDate,
    });
    set({ selectedCalendarDate, selectedMonth: nextMonth, selectedYear: nextYear });
  },

  setTheme: (theme) => {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
    applyThemeToDom(theme);
    set({ theme });
  },

  toggleTheme: () => {
    const cur = get().theme;
    const next: ThemeMode = cur === 'light' ? 'dark' : cur === 'dark' ? 'system' : 'light';
    get().setTheme(next);
  },

  setLocale: (locale) => {
    try {
      localStorage.setItem(LOCALE_KEY, locale);
    } catch {
      // ignore
    }
    applyLocaleToDom(locale);
    set({ locale });
  },

  toggleLocale: () => {
    const next = get().locale === 'zh-CN' ? 'en-US' : 'zh-CN';
    get().setLocale(next);
  },

  setAutoExpandAAInMultiMember: (autoExpandAAInMultiMember) => {
    try {
      localStorage.setItem(AUTO_AA_KEY, String(autoExpandAAInMultiMember));
    } catch {
      // ignore
    }
    set({ autoExpandAAInMultiMember });
  },

  openTxEditor: (opts) => set({ rightPane: { kind: 'tx-editor', ...opts } }),
  openMemberTrace: (memberId) => set({ rightPane: { kind: 'member-trace', memberId } }),
  closeRightPane: () => set({ rightPane: null }),

  setCreateLedgerOpen: (createLedgerOpen) => set({ createLedgerOpen }),
  setExportModalOpen: (exportModalOpen) => set({ exportModalOpen }),
  setProfileModalOpen: (profileModalOpen) => set({ profileModalOpen }),
  openReceiptModal: (receiptTx) => set({ receiptTx }),
  closeReceiptModal: () => set({ receiptTx: null }),
  setGlobalSearchQuery: (globalSearchQuery) => set({ globalSearchQuery }),
  openSettlementModal: (settlementTarget) => set({ settlementTarget }),
  closeSettlementModal: () => set({ settlementTarget: null }),

  setLedgerOrder: (ledgerOrder) => {
    writeStorage(LEDGER_ORDER_KEY, ledgerOrder);
    set({ ledgerOrder });
  },

  setCategoryOrder: (ledgerId, ids) => {
    const next = { ...get().categoryOrder, [ledgerId]: ids };
    writeStorage(CATEGORY_ORDER_KEY, next);
    set({ categoryOrder: next });
  },

  setTemplateOrder: (ledgerId, ids) => {
    const next = { ...get().templateOrder, [ledgerId]: ids };
    writeStorage(TEMPLATE_ORDER_KEY, next);
    set({ templateOrder: next });
  },

  setBatchMode: (batchMode) =>
    set({ batchMode, selectedTxIds: batchMode ? get().selectedTxIds : [] }),

  toggleSelectTx: (id) => {
    const current = get().selectedTxIds;
    const exists = current.includes(id);
    set({ selectedTxIds: exists ? current.filter((x) => x !== id) : [...current, id] });
  },

  setSelectedTxIds: (selectedTxIds) => set({ selectedTxIds }),
  clearSelection: () => set({ selectedTxIds: [], batchMode: false }),

  pushToast: (message, tone = 'neutral') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, tone }] }));
    window.setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((item) => item.id !== id) }));
    }, 3200);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((item) => item.id !== id) })),
}));

// Keep system theme synced dynamically when theme === 'system'
if (typeof window !== 'undefined' && window.matchMedia) {
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  mql.addEventListener('change', () => {
    if (useUiStore.getState().theme === 'system') {
      applyThemeToDom('system');
    }
  });
}

export function applyCustomOrder<T extends { id: string }>(
  items: T[],
  order: string[] | undefined,
): T[] {
  if (!order || order.length === 0) return items;
  const indexMap = new Map(order.map((id, idx) => [id, idx]));
  return [...items].sort((a, b) => {
    const ia = indexMap.get(a.id);
    const ib = indexMap.get(b.id);
    if (ia !== undefined && ib !== undefined) return ia - ib;
    if (ia !== undefined) return -1;
    if (ib !== undefined) return 1;
    return 0;
  });
}
