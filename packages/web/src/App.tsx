import * as React from 'react';
import { MotionConfig } from 'motion/react';
import { useAuthStore } from './store/useAuthStore';
import { useLedgerStore } from './store/useLedgerStore';
import { useUiStore } from './store/useUiStore';
import { AppShell } from './components/AppShell';
import { CreateLedgerModal } from './components/CreateLedgerModal';
import { ExportExcelModal } from './components/ExportExcelModal';
import { ProfileModal } from './components/ProfileModal';
import { ReceiptPrinterModal } from './components/ReceiptPrinterModal';
import { SettlementModal } from './components/SettlementModal';
import { ToastStack } from './components/ToastStack';
import { AppBootSkeleton } from './components/ui/skeleton';
import { AuthView } from './views/AuthView';
import { DashboardView } from './views/DashboardView';
import { TransactionsView } from './views/TransactionsView';
import { CalendarView } from './views/CalendarView';
import { AACenterView } from './views/AACenterView';
import { CollaborationView } from './views/CollaborationView';
import { SettingsView } from './views/SettingsView';
import { SimpleStreamView } from './views/SimpleStreamView';
import { SimpleAAView } from './views/SimpleAAView';
import { SimpleSettingsView } from './views/SimpleSettingsView';

export function App() {
  const user = useAuthStore((s) => s.user);
  const checking = useAuthStore((s) => s.checking);
  const checkAuth = useAuthStore((s) => s.checkAuth);
  const loadLedgers = useLedgerStore((s) => s.loadLedgers);
  const loadingLedger = useLedgerStore((s) => s.loadingLedger);
  const ledgers = useLedgerStore((s) => s.ledgers);
  const disconnectSSE = useLedgerStore((s) => s.disconnectSSE);
  const interfaceMode = useUiStore((s) => s.interfaceMode);
  const simpleTab = useUiStore((s) => s.simpleTab);
  const activeDomain = useUiStore((s) => s.activeDomain);
  const ledgerSubPage = useUiStore((s) => s.domainSubPages.ledger);

  React.useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  React.useEffect(() => {
    if (user) {
      void loadLedgers();
    } else {
      disconnectSSE();
    }
    return () => {
      disconnectSSE();
    };
  }, [user, loadLedgers, disconnectSSE]);

  const renderView = () => {
    if (interfaceMode === 'simple') {
      switch (simpleTab) {
        case 'aa':
          return <SimpleAAView />;
        case 'settings':
          return <SimpleSettingsView />;
        case 'transactions':
        default:
          return <SimpleStreamView />;
      }
    }

    switch (activeDomain) {
      case 'ledger':
        if (ledgerSubPage === 'overview') return <DashboardView />;
        if (ledgerSubPage === 'calendar') return <CalendarView />;
        return <TransactionsView />;
      case 'aa':
        return <AACenterView />;
      case 'collaboration':
        return <CollaborationView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <DashboardView />;
    }
  };

  const showBootSkeleton = checking || (Boolean(user) && loadingLedger && ledgers.length === 0);

  return (
    <MotionConfig reducedMotion="user">
      {showBootSkeleton ? (
        <AppBootSkeleton />
      ) : !user ? (
        <AuthView />
      ) : (
        <AppShell>{renderView()}</AppShell>
      )}
      <CreateLedgerModal />
      <ExportExcelModal />
      <ProfileModal />
      <ReceiptPrinterModal />
      <SettlementModal />
      <ToastStack />
    </MotionConfig>
  );
}
export default App;
