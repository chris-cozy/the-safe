import { useState } from "react";
import {
  ArrowDownToLine,
  BarChart3,
  ChartPie,
  CircleEllipsis,
  CreditCard,
  Database,
  FileText,
  House,
  Landmark,
  Plus,
  RefreshCw,
  Repeat2,
  Settings,
  Vault,
  type LucideIcon
} from "lucide-react";
import { monthKey } from "./shared/finance";
import { Modal, MonthPicker } from "./components/Common";
import { EntryForm } from "./components/EntryForm";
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

export type LedgerMode = "review" | "history" | "month";

function BrandIcon() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <circle cx="20" cy="20" r="17" />
      <circle cx="20" cy="20" r="5" />
      <path d="M20 8v7m0 10v7M8 20h7m10 0h7" />
    </svg>
  );
}

const sections: { name: string; views: [ViewId, string, LucideIcon][] }[] = [
  {
    name: "Money",
    views: [
      ["dashboard", "Overview", House],
      ["accounts", "Accounts", Landmark],
      ["transactions", "Transactions", CreditCard],
      ["deposits", "Deposits", ArrowDownToLine]
    ]
  },
  {
    name: "Planning",
    views: [
      ["budgets", "Budgets", ChartPie],
      ["recurring", "Recurring", Repeat2],
      ["trends", "Trends", BarChart3],
      ["tax", "Tax", FileText]
    ]
  },
  {
    name: "Utilities",
    views: [
      ["import-export", "Data & backups", Database],
      ["settings", "Settings", Settings]
    ]
  }
];

export const App = () => {
  const [view, setView] = useState<ViewId>("dashboard");
  const [period, setPeriod] = useState(() => monthKey(new Date()));
  const [menu, setMenu] = useState<"Plan" | "More" | null>(null);
  const [ledgerMode, setLedgerMode] = useState<LedgerMode>("month");
  const [add, setAdd] = useState(false);
  const { data, loading, error, refresh, mutate } = useFinanceData();
  const navigate = (to: ViewId, mode: LedgerMode = "month") => {
    setAdd(false);
    setView(to);
    setLedgerMode(mode);
    setMenu(null);
    window.scrollTo(0, 0);
  };
  const active = view === "backup-restore" ? "import-export" : view;
  const title = sections.flatMap((s) => s.views).find(([id]) => id === active)?.[1];
  const links = (index: number, subset?: ViewId[]) =>
    sections[index].views
      .filter(([id]) => !subset || subset.includes(id))
      .map(([id, label, Icon]) => (
        <button key={id} className="nav-item" aria-current={id === active ? "page" : undefined} onClick={() => navigate(id)}>
          <Icon size={20} />
          {label}
        </button>
      ));

  if (!data)
    return (
      <main className="boot-screen">
        <Vault size={36} />
        <h1>{error || "Opening The Safe"}</h1>
        {error && (
          <button className="button" onClick={refresh}>
            Retry
          </button>
        )}
      </main>
    );

  const props = { data, mutate };
  return (
    <div className={"app-shell accent-" + data.settings.accent}>
      <aside className="sidebar">
        <button className="brand" onClick={() => navigate("dashboard")}>
          <BrandIcon />
          The Safe
        </button>
        <nav aria-label="Main navigation">
          {sections.map((section, index) => (
            <div key={section.name} className="nav-group">
              {index !== 2 && <span>{section.name}</span>}
              {links(index)}
            </div>
          ))}
        </nav>
        <div className="local">
          <i />
          Local only
          <button className="icon-button" aria-label="Refresh data" title="Refresh data" disabled={loading} onClick={refresh}>
            <RefreshCw size={16} />
          </button>
        </div>
      </aside>
      <main className={"content view-" + view}>
        <header className="topbar">
          <h1>
            {view === "dashboard" && (
              <span className="mobile-brand">
                <BrandIcon />
                The Safe
              </span>
            )}
            <span className="page-title">{title}</span>
          </h1>
          {view === "dashboard" && <MonthPicker value={period} onChange={setPeriod} />}
          {view !== "transactions" && (
            <button className="button primary global-add" onClick={() => setAdd(true)}>
              <Plus size={19} />
              Add entry
            </button>
          )}
        </header>
        {error && (
          <div role="alert">
            {error} <button onClick={refresh}>Retry</button>
          </div>
        )}
        {view === "dashboard" && <Dashboard data={data} navigate={navigate} period={period} />}
        {view === "accounts" && <AccountsScreen {...props} />}
        {view === "transactions" && (
          <TransactionsScreen {...props} initialPeriod={period} initialMode={ledgerMode} add={add} onAddChange={setAdd} />
        )}
        {view === "deposits" && <DepositsScreen {...props} />}
        {view === "budgets" && <BudgetsScreen {...props} initialPeriod={period} />}
        {view === "recurring" && <RecurringScreen {...props} />}
        {view === "trends" && <TrendsScreen {...props} />}
        {view === "tax" && <TaxScreen {...props} />}
        {active === "import-export" && (
          <>
            <div className="tabs data-tabs">
              <button aria-pressed={view === "import-export"} onClick={() => setView("import-export")}>
                CSV import & export
              </button>
              <button aria-pressed={view === "backup-restore"} onClick={() => setView("backup-restore")}>
                Backup & restore
              </button>
            </div>
            {view === "import-export" ? (
              <ImportExportScreen {...props} refresh={refresh} />
            ) : (
              <BackupRestoreScreen mutate={mutate} refresh={refresh} />
            )}
          </>
        )}
        {view === "settings" && <SettingsScreen {...props} />}
      </main>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button aria-pressed={view === "dashboard"} onClick={() => navigate("dashboard")}>
          <House />
          Home
        </button>
        <button aria-pressed={view === "transactions"} onClick={() => navigate("transactions")}>
          <CreditCard />
          Activity
        </button>
        <button className="quick-add" aria-label="Add entry" onClick={() => setAdd(true)}>
          <Plus />
        </button>
        <button aria-pressed={sections[1].views.some(([id]) => id === view)} onClick={() => setMenu("Plan")}>
          <BarChart3 />
          Plan
        </button>
        <button aria-pressed={["accounts", "deposits", "settings", "import-export"].includes(active)} onClick={() => setMenu("More")}>
          <CircleEllipsis />
          More
        </button>
      </nav>
      {menu && (
        <Modal title={menu} onClose={() => setMenu(null)}>
          {menu === "Plan" ? (
            links(1)
          ) : (
            <>
              {links(0, ["accounts", "deposits"])}
              {links(2)}
              <button
                className="nav-item"
                onClick={() => {
                  setMenu(null);
                  void refresh();
                }}
              >
                <RefreshCw size={18} />
                Refresh data
              </button>
            </>
          )}
        </Modal>
      )}
      {add && view !== "transactions" && <EntryForm {...props} onClose={() => setAdd(false)} />}
    </div>
  );
};
