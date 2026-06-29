import { useMemo, useState } from "react";
import {
  ArrowDownUp,
  Banknote,
  BarChart3,
  CalendarClock,
  DatabaseBackup,
  FileText,
  LayoutDashboard,
  PiggyBank,
  ReceiptText,
  Settings,
  Tags,
  UploadCloud,
  WalletCards
} from "lucide-react";
import { useFinanceData } from "./hooks/useFinanceData";
import { Dashboard } from "./components/Dashboard";
import { AccountsScreen } from "./components/AccountsScreen";
import { TransactionsScreen } from "./components/TransactionsScreen";
import { DepositsScreen } from "./components/DepositsScreen";
import { BudgetsScreen } from "./components/BudgetsScreen";
import { RecurringScreen } from "./components/RecurringScreen";
import { TrendsScreen } from "./components/TrendsScreen";
import { TaxScreen } from "./components/TaxScreen";
import { ImportExportScreen } from "./components/ImportExportScreen";
import { BackupRestoreScreen } from "./components/BackupRestoreScreen";
import { SettingsScreen } from "./components/SettingsScreen";

export type ViewId =
  | "dashboard"
  | "accounts"
  | "transactions"
  | "deposits"
  | "budgets"
  | "recurring"
  | "trends"
  | "tax"
  | "import-export"
  | "backup-restore"
  | "settings";

const views = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "accounts", label: "Accounts", icon: WalletCards },
  { id: "transactions", label: "Transactions", icon: ArrowDownUp },
  { id: "deposits", label: "Deposits", icon: Banknote },
  { id: "budgets", label: "Budgets", icon: PiggyBank },
  { id: "recurring", label: "Recurring", icon: CalendarClock },
  { id: "trends", label: "Trends", icon: BarChart3 },
  { id: "tax", label: "Tax", icon: FileText },
  { id: "import-export", label: "Import / Export", icon: UploadCloud },
  { id: "backup-restore", label: "Backup / Restore", icon: DatabaseBackup },
  { id: "settings", label: "Settings", icon: Settings }
] satisfies { id: ViewId; label: string; icon: typeof LayoutDashboard }[];

export const App = () => {
  const [activeView, setActiveView] = useState<ViewId>("dashboard");
  const { data, loading, error, refresh, mutate } = useFinanceData();

  const activeLabel = useMemo(() => views.find((view) => view.id === activeView)?.label ?? "Dashboard", [activeView]);

  if (loading && !data) {
    return (
      <main className="boot-screen">
        <div className="boot-card">
          <DatabaseBackup size={34} />
          <span>Mounting local vault</span>
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="boot-screen">
        <div className="boot-card error">
          <ReceiptText size={34} />
          <span>{error || "Unable to load local finance data."}</span>
          <button className="button primary" onClick={refresh}>
            Retry
          </button>
        </div>
      </main>
    );
  }

  return (
    <div className={`app-shell accent-${data.settings.accent}`}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Tags size={22} />
          </div>
          <div>
            <strong>The Safe</strong>
            <span>Local ledger</span>
          </div>
        </div>
        <nav className="nav-list" aria-label="Main navigation">
          {views.map((view) => {
            const Icon = view.icon;
            return (
              <button
                className={`nav-item ${activeView === view.id ? "active" : ""}`}
                key={view.id}
                onClick={() => setActiveView(view.id)}
                title={view.label}
              >
                <Icon size={18} />
                <span>{view.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="local-chip">
          <span className="pulse" />
          local-only
        </div>
      </aside>

      <main className="content">
        <header className="topbar">
          <div>
            <span className="eyebrow">workspace</span>
            <h1>{activeLabel}</h1>
          </div>
          <button className="button ghost" onClick={refresh}>
            Refresh
          </button>
        </header>

        {activeView === "dashboard" && <Dashboard data={data} setView={setActiveView} />}
        {activeView === "accounts" && <AccountsScreen data={data} mutate={mutate} />}
        {activeView === "transactions" && <TransactionsScreen data={data} mutate={mutate} />}
        {activeView === "deposits" && <DepositsScreen data={data} mutate={mutate} />}
        {activeView === "budgets" && <BudgetsScreen data={data} mutate={mutate} />}
        {activeView === "recurring" && <RecurringScreen data={data} mutate={mutate} />}
        {activeView === "trends" && <TrendsScreen data={data} mutate={mutate} />}
        {activeView === "tax" && <TaxScreen data={data} mutate={mutate} />}
        {activeView === "import-export" && <ImportExportScreen data={data} mutate={mutate} refresh={refresh} />}
        {activeView === "backup-restore" && <BackupRestoreScreen mutate={mutate} refresh={refresh} />}
        {activeView === "settings" && <SettingsScreen data={data} mutate={mutate} />}
      </main>
    </div>
  );
};
