import { create } from 'zustand';
import { api, getStoredToken } from '../lib/api';
import type {
  Account,
  Category,
  Ledger,
  LedgerMember,
  QuickTemplateDTO,
  RecurringRuleDTO,
  Tag,
} from '../lib/types';

const ACTIVE_LEDGER_KEY = 'bookisle_active_ledger';

let activeEventSource: EventSource | null = null;
let reconnectTimer: number | null = null;

function readSavedLedgerId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_LEDGER_KEY);
  } catch {
    return null;
  }
}

function saveLedgerId(id: string | null) {
  try {
    if (id) localStorage.setItem(ACTIVE_LEDGER_KEY, id);
    else localStorage.removeItem(ACTIVE_LEDGER_KEY);
  } catch {
    // ignore
  }
}

export type SSEStatus = 'connected' | 'reconnecting' | 'offline';

interface LedgerState {
  ledgers: Ledger[];
  activeLedgerId: string | null;
  loadingLedger: boolean;
  members: LedgerMember[];
  accounts: Account[];
  categories: Category[];
  tags: Tag[];
  templates: QuickTemplateDTO[];
  recurringRules: RecurringRuleDTO[];
  sseStatus: SSEStatus;
  revision: number;

  loadLedgers: (preferLedgerId?: string) => Promise<void>;
  selectLedger: (ledgerId: string) => Promise<void>;
  refreshLedgerMeta: () => Promise<void>;
  bumpRevision: () => void;
  connectSSE: (ledgerId: string) => void;
  disconnectSSE: () => void;
  reset: () => void;
}

export const useLedgerStore = create<LedgerState>((set, get) => ({
  ledgers: [],
  activeLedgerId: null,
  loadingLedger: false,
  members: [],
  accounts: [],
  categories: [],
  tags: [],
  templates: [],
  recurringRules: [],
  sseStatus: 'offline',
  revision: 0,

  loadLedgers: async (preferLedgerId) => {
    const ledgers = await api.listLedgers();
    const current = preferLedgerId ?? get().activeLedgerId ?? readSavedLedgerId();
    const valid = ledgers.find((l) => l.id === current)?.id ?? ledgers[0]?.id ?? null;
    set({ ledgers });
    if (valid) {
      await get().selectLedger(valid);
    } else {
      get().disconnectSSE();
      set({
        activeLedgerId: null,
        members: [],
        accounts: [],
        categories: [],
        tags: [],
        templates: [],
        recurringRules: [],
      });
    }
  },

  selectLedger: async (ledgerId) => {
    saveLedgerId(ledgerId);
    set({ activeLedgerId: ledgerId, loadingLedger: true });
    get().connectSSE(ledgerId);
    try {
      await get().refreshLedgerMeta();
      set((s) => ({ loadingLedger: false, revision: s.revision + 1 }));
    } catch {
      set({ loadingLedger: false });
    }
  },

  refreshLedgerMeta: async () => {
    const ledgerId = get().activeLedgerId;
    if (!ledgerId) return;
    const [members, accounts, categories, tags, templates, recurringRules] = await Promise.all([
      api.listMembers(ledgerId),
      api.listAccounts(ledgerId),
      api.listCategories(ledgerId),
      api.listTags(ledgerId),
      api.listTemplates(ledgerId),
      api.listRecurring(ledgerId),
    ]);
    if (get().activeLedgerId !== ledgerId) return;
    set({ members, accounts, categories, tags, templates, recurringRules });
  },

  bumpRevision: () => set((s) => ({ revision: s.revision + 1 })),

  connectSSE: (ledgerId) => {
    get().disconnectSSE();
    if (typeof EventSource === 'undefined') return;
    const token = getStoredToken();
    const url = token
      ? `/api/ledgers/${ledgerId}/events?token=${encodeURIComponent(token)}`
      : `/api/ledgers/${ledgerId}/events`;

    set({ sseStatus: 'reconnecting' });
    const es = new EventSource(url, { withCredentials: true });
    activeEventSource = es;

    es.onopen = () => {
      if (activeEventSource === es) {
        set({ sseStatus: 'connected' });
      }
    };

    const handleChange = () => {
      if (get().activeLedgerId !== ledgerId) return;
      void get().refreshLedgerMeta();
      set((s) => ({ revision: s.revision + 1 }));
    };

    es.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data) as { type?: string };
        if (parsed.type === 'heartbeat' || parsed.type === 'connected' || parsed.type === 'ping') {
          set({ sseStatus: 'connected' });
          return;
        }
      } catch {
        // non-json ping
      }
      handleChange();
    };

    const eventNames = [
      'transaction.created',
      'transaction.updated',
      'transaction.deleted',
      'transaction.batch_updated',
      'transaction.batch_edited',
      'settlement.created',
      'settlement.deleted',
      'member.added',
      'member.updated',
      'member.removed',
      'ledger.updated',
      'account.changed',
      'category.changed',
      'tag.changed',
      'recurring.changed',
      'template.changed',
      'meta.updated',
      'change',
    ];
    for (const evtName of eventNames) {
      es.addEventListener(evtName, handleChange);
    }

    es.onerror = () => {
      if (activeEventSource !== es) return;
      set({ sseStatus: 'reconnecting' });
      es.close();
      activeEventSource = null;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      reconnectTimer = window.setTimeout(() => {
        if (get().activeLedgerId === ledgerId) {
          get().connectSSE(ledgerId);
        }
      }, 3000);
    };
  },

  disconnectSSE: () => {
    if (reconnectTimer) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (activeEventSource) {
      activeEventSource.close();
      activeEventSource = null;
    }
    set({ sseStatus: 'offline' });
  },

  reset: () => {
    get().disconnectSSE();
    saveLedgerId(null);
    set({
      ledgers: [],
      activeLedgerId: null,
      loadingLedger: false,
      members: [],
      accounts: [],
      categories: [],
      tags: [],
      templates: [],
      recurringRules: [],
      revision: 0,
    });
  },
}));
