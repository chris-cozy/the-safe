import { useMemo, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronLeft, ChevronRight, Copy, Filter, Pencil, PlusCircle, RotateCcw, Save, Search, Trash2 } from "lucide-react";
import type { MutateFinanceData } from "../api";
import type { AppData, Transaction, TransactionType, Transfer } from "../shared/types";
import { currency, monthKey, todayIso } from "../shared/finance";
import { EmptyState, Field, Modal, Panel, StatusPill } from "./Common";

const transactionTypes: TransactionType[] = ["income", "expense", "refund", "adjustment", "investment_contribution"];

type TransactionDraft = Omit<Transaction, "createdAt" | "updatedAt" | "recurringRuleId"> & {
  categoryId?: string;
  recurringRuleId?: string;
};

type TransferDraft = Omit<Transfer, "createdAt" | "updatedAt">;

type DateScopeMode = "month" | "range" | "all";

type DateRange = {
  start: string;
  end: string;
};

type TransactionFilters = {
  query: string;
  accountId: string;
  categoryId: string;
  tagId: string;
  type: string;
  min: string;
  max: string;
  tax: string;
  reviewed: string;
  reconciled: string;
  recurring: string;
};

type FilterKey = "date" | "details" | "type" | "account" | "category" | "flags" | "amount";

type LedgerRow =
  | { kind: "transaction"; id: string; date: string; label: string; type: string; account: string; amount: number; original: Transaction }
  | { kind: "transfer"; id: string; date: string; label: string; type: string; account: string; amount: number; original: Transfer };

type SpendingCategory = {
  key: string;
  name: string;
  color: string;
};

type SpendingChartRow = {
  accountId: string;
  account: string;
  total: number;
  [key: string]: string | number;
};

const emptyFilters: TransactionFilters = {
  query: "",
  accountId: "",
  categoryId: "",
  tagId: "",
  type: "",
  min: "",
  max: "",
  tax: "",
  reviewed: "",
  reconciled: "",
  recurring: ""
};

const chartColors = ["#22d3ee", "#34d399", "#f59e0b", "#f472b6", "#60a5fa", "#a78bfa", "#fb7185", "#2dd4bf"];
const chartColor = (index: number) => chartColors[index % chartColors.length];

const currentPeriod = () => monthKey(new Date());
const dateForPeriod = (period: string) => (period === currentPeriod() ? todayIso() : `${period}-01`);
const defaultDateRange = (): DateRange => ({ start: `${currentPeriod()}-01`, end: todayIso() });

const normalizedDateRange = ({ start, end }: DateRange): DateRange => {
  if (start && end && start > end) {
    return { start: end, end: start };
  }
  return { start, end };
};

const formatPeriod = (period: string) =>
  new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date(`${period}-01T00:00:00`));

const formatDate = (date: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(`${date}T00:00:00`));

const formatDateRange = (dateRange: DateRange) => {
  const { start, end } = normalizedDateRange(dateRange);
  if (start && end) return `${formatDate(start)} - ${formatDate(end)}`;
  if (start) return `From ${formatDate(start)}`;
  if (end) return `Through ${formatDate(end)}`;
  return "Custom range";
};

const newTransaction = (accountId?: string, categoryId?: string, date = todayIso()): TransactionDraft => ({
  id: "",
  date,
  type: "expense" as TransactionType,
  accountId: accountId || "",
  amount: 0,
  categoryId: categoryId || undefined,
  tags: [] as string[],
  notes: "",
  taxRelevant: false,
  reviewed: false,
  reconciled: false
});

const newTransfer = (sourceAccountId?: string, destinationAccountId?: string, date = todayIso()): TransferDraft => ({
  id: "",
  date,
  sourceAccountId: sourceAccountId || "",
  destinationAccountId: destinationAccountId || "",
  amount: 0,
  notes: "",
  tags: [] as string[],
  status: "posted" as Transfer["status"]
});

export const TransactionsScreen = ({ data, mutate }: { data: AppData; mutate: MutateFinanceData }) => {
  const [period, setPeriod] = useState(currentPeriod());
  const [dateScopeMode, setDateScopeMode] = useState<DateScopeMode>("month");
  const [dateRange, setDateRange] = useState<DateRange>(defaultDateRange);
  const [mode, setMode] = useState<"transaction" | "transfer">("transaction");
  const [txDraft, setTxDraft] = useState<TransactionDraft>(newTransaction(data.accounts[0]?.id, data.categories[0]?.id, dateForPeriod(currentPeriod())));
  const [transferDraft, setTransferDraft] = useState<TransferDraft>(newTransfer(data.accounts[0]?.id, data.accounts[1]?.id ?? data.accounts[0]?.id, dateForPeriod(currentPeriod())));
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<FilterKey | null>(null);
  const [filters, setFilters] = useState<TransactionFilters>(emptyFilters);

  const editingTx = Boolean(txDraft.id);
  const editingTransfer = Boolean(transferDraft.id);
  const dateScopeLabel = dateScopeMode === "month" ? formatPeriod(period) : dateScopeMode === "range" ? formatDateRange(dateRange) : "All history";
  const selectedAccount = data.accounts.find((account) => account.id === filters.accountId);
  const hasDateFilter = dateScopeMode !== "month" || period !== currentPeriod();
  const hasColumnFilters =
    hasDateFilter ||
    Boolean(filters.query || filters.accountId || filters.categoryId || filters.tagId || filters.type || filters.min || filters.max || filters.tax || filters.reviewed || filters.reconciled || filters.recurring);

  const defaultAccountId = filters.accountId || data.accounts.find((account) => !account.archived)?.id || data.accounts[0]?.id || "";
  const defaultCategoryId =
    filters.categoryId || data.categories.find((category) => !category.archived && category.type === "expense")?.id || data.categories.find((category) => !category.archived)?.id || data.categories[0]?.id;
  const incomeSourceOptions = Array.from(new Set(data.transactions.map((transaction) => transaction.incomeSource?.trim()).filter(Boolean) as string[])).sort();

  const defaultDestinationAccountId = (sourceAccountId: string) => data.accounts.find((account) => account.id !== sourceAccountId)?.id ?? sourceAccountId;

  const dateForCurrentScope = () => {
    const today = todayIso();
    if (dateScopeMode === "month") return dateForPeriod(period);
    if (dateScopeMode === "range") {
      const { start, end } = normalizedDateRange(dateRange);
      if (end && today > end) return end;
      if (start && today < start) return start;
    }
    return today;
  };

  const resetDrafts = () => {
    const transactionAccountId = defaultAccountId;
    const scopedDate = dateForCurrentScope();
    setTxDraft(newTransaction(transactionAccountId, defaultCategoryId, scopedDate));
    setTransferDraft(newTransfer(transactionAccountId, defaultDestinationAccountId(transactionAccountId), scopedDate));
  };

  const openAddModal = () => {
    const transactionAccountId = defaultAccountId;
    const scopedDate = dateForCurrentScope();
    setMode("transaction");
    setTxDraft(newTransaction(transactionAccountId, defaultCategoryId, scopedDate));
    setTransferDraft(newTransfer(transactionAccountId, defaultDestinationAccountId(transactionAccountId), scopedDate));
    setEntryModalOpen(true);
  };

  const closeEntryModal = () => {
    setEntryModalOpen(false);
    resetDrafts();
  };

  const shiftMonth = (offset: number) => {
    const [year, month] = period.split("-").map(Number);
    setPeriod(monthKey(new Date(year, month - 1 + offset, 1)));
  };

  const clearFilter = (filterKey: FilterKey) => {
    if (filterKey === "date") {
      setDateScopeMode("month");
      setPeriod(currentPeriod());
      setDateRange(defaultDateRange());
      return;
    }
    if (filterKey === "details") {
      setFilters((current) => ({ ...current, query: "", tagId: "" }));
      return;
    }
    if (filterKey === "flags") {
      setFilters((current) => ({ ...current, tax: "", reviewed: "", reconciled: "", recurring: "" }));
      return;
    }
    if (filterKey === "amount") {
      setFilters((current) => ({ ...current, min: "", max: "" }));
      return;
    }
    setFilters((current) => ({ ...current, [filterKey === "type" ? "type" : filterKey === "account" ? "accountId" : "categoryId"]: "" }));
  };

  const clearAllFilters = () => {
    setDateScopeMode("month");
    setPeriod(currentPeriod());
    setDateRange(defaultDateRange());
    setFilters(emptyFilters);
    setActiveFilter(null);
  };

  const isFilterActive = (filterKey: FilterKey) => {
    if (filterKey === "date") return hasDateFilter;
    if (filterKey === "details") return Boolean(filters.query || filters.tagId);
    if (filterKey === "type") return Boolean(filters.type);
    if (filterKey === "account") return Boolean(filters.accountId);
    if (filterKey === "category") return Boolean(filters.categoryId);
    if (filterKey === "flags") return Boolean(filters.tax || filters.reviewed || filters.reconciled || filters.recurring);
    return Boolean(filters.min || filters.max);
  };

  const renderFilterHeader = (label: string, filterKey: FilterKey, content: ReactNode, align: "left" | "right" = "left") => (
    <div className={`column-header-control ${align === "right" ? "align-right" : ""}`}>
      <span>{label}</span>
      <button
        className={`column-filter-button ${isFilterActive(filterKey) ? "active" : ""}`}
        onClick={() => setActiveFilter((current) => (current === filterKey ? null : filterKey))}
        title={`Filter ${label}`}
        aria-label={`Filter ${label}`}
        type="button"
      >
        <Filter size={13} />
      </button>
      {activeFilter === filterKey && (
        <div className="column-filter-popover">
          {content}
          <div className="column-filter-actions">
            <button className="button small ghost" onClick={() => clearFilter(filterKey)} type="button">
              Clear
            </button>
            <button className="button small" onClick={() => setActiveFilter(null)} type="button">
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );

  const renderDateScopeControls = (variant: "toolbar" | "popover") => (
    <div className={`date-scope-controls ${variant === "popover" ? "compact" : ""}`}>
      <div className="field transactions-date-mode-field">
        <span>View</span>
        <div className="segmented transactions-date-mode" aria-label="Ledger date view">
          <button className={dateScopeMode === "month" ? "active" : ""} onClick={() => setDateScopeMode("month")} type="button">
            Month
          </button>
          <button className={dateScopeMode === "range" ? "active" : ""} onClick={() => setDateScopeMode("range")} type="button">
            Range
          </button>
          <button className={dateScopeMode === "all" ? "active" : ""} onClick={() => setDateScopeMode("all")} type="button">
            All
          </button>
        </div>
      </div>
      {dateScopeMode === "month" && (
        <div className="period-switcher" aria-label="Ledger month">
          <button className="icon-button" onClick={() => shiftMonth(-1)} title="Previous month" aria-label="Previous month" type="button">
            <ChevronLeft size={16} />
          </button>
          <Field label="Month">
            <input type="month" value={period} onChange={(event) => setPeriod(event.target.value)} />
          </Field>
          <button className="icon-button" onClick={() => shiftMonth(1)} title="Next month" aria-label="Next month" type="button">
            <ChevronRight size={16} />
          </button>
        </div>
      )}
      {dateScopeMode === "range" && (
        <div className="date-range-fields">
          <Field label="Start">
            <input type="date" value={dateRange.start} onChange={(event) => setDateRange((current) => ({ ...current, start: event.target.value }))} />
          </Field>
          <Field label="End">
            <input type="date" value={dateRange.end} onChange={(event) => setDateRange((current) => ({ ...current, end: event.target.value }))} />
          </Field>
        </div>
      )}
    </div>
  );

  const ledgerRows = useMemo<LedgerRow[]>(() => {
    const txRows: LedgerRow[] = data.transactions.map((transaction) => ({
      kind: "transaction",
      id: transaction.id,
      date: transaction.date,
      label: transaction.notes || transaction.type.replace("_", " "),
      type: transaction.type,
      account: data.accounts.find((account) => account.id === transaction.accountId)?.name ?? "Unknown",
      amount: transaction.amount,
      original: transaction
    }));
    const transferRows: LedgerRow[] = data.transfers.map((transfer) => ({
      kind: "transfer",
      id: transfer.id,
      date: transfer.date,
      label: transfer.notes || "Transfer",
      type: "transfer",
      account: `${data.accounts.find((account) => account.id === transfer.sourceAccountId)?.name ?? "Source"} -> ${
        data.accounts.find((account) => account.id === transfer.destinationAccountId)?.name ?? "Destination"
      }`,
      amount: transfer.amount,
      original: transfer
    }));

    return [...txRows, ...transferRows]
      .filter((row) => {
        if (dateScopeMode === "all") return true;
        if (dateScopeMode === "month") return row.date.startsWith(period);
        const { start, end } = normalizedDateRange(dateRange);
        return (!start || row.date >= start) && (!end || row.date <= end);
      })
      .filter((row) => {
        const query = filters.query.trim().toLowerCase();
        if (!query) return true;
        const category =
          row.kind === "transaction" ? data.categories.find((item) => item.id === row.original.categoryId)?.name ?? "" : "transfer";
        const tags = row.original.tags.map((tagId) => data.tags.find((tag) => tag.id === tagId)?.name ?? tagId).join(" ");
        return `${row.label} ${row.account} ${row.type} ${category} ${tags}`.toLowerCase().includes(query);
      })
      .filter((row) => !filters.accountId || (row.kind === "transaction" ? row.original.accountId === filters.accountId : row.original.sourceAccountId === filters.accountId || row.original.destinationAccountId === filters.accountId))
      .filter((row) => !filters.categoryId || (row.kind === "transaction" && row.original.categoryId === filters.categoryId))
      .filter((row) => !filters.tagId || row.original.tags.includes(filters.tagId))
      .filter((row) => !filters.type || row.type === filters.type)
      .filter((row) => !filters.min || row.amount >= Number(filters.min))
      .filter((row) => !filters.max || row.amount <= Number(filters.max))
      .filter((row) => !filters.tax || (row.kind === "transaction" && String(row.original.taxRelevant) === filters.tax))
      .filter((row) => !filters.reviewed || (row.kind === "transaction" && String(row.original.reviewed) === filters.reviewed))
      .filter((row) => !filters.reconciled || (row.kind === "transaction" && String(row.original.reconciled) === filters.reconciled))
      .filter((row) => !filters.recurring || (row.kind === "transaction" && String(Boolean(row.original.recurringRuleId)) === filters.recurring))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [data.accounts, data.categories, data.tags, data.transactions, data.transfers, dateRange, dateScopeMode, filters, period]);

  const spendingChart = useMemo(() => {
    const categories = new Map<string, SpendingCategory>();
    const rows = new Map<string, SpendingChartRow>();

    for (const row of ledgerRows) {
      if (row.kind !== "transaction" || row.original.type !== "expense") continue;
      const transaction = row.original;
      const accountId = transaction.accountId || "unassigned";
      const account = data.accounts.find((item) => item.id === accountId);
      const category = data.categories.find((item) => item.id === transaction.categoryId);
      const categoryId = transaction.categoryId ?? "uncategorized";
      const categoryKey = `category_${categoryId.replace(/[^a-zA-Z0-9_]/g, "_")}`;

      if (!categories.has(categoryId)) {
        categories.set(categoryId, {
          key: categoryKey,
          name: category?.name ?? "Uncategorized",
          color: category?.color || chartColor(categories.size)
        });
      }

      const chartRow =
        rows.get(accountId) ??
        ({
          accountId,
          account: account?.name ?? "Unassigned",
          total: 0
        } satisfies SpendingChartRow);
      const value = Math.abs(transaction.amount);
      chartRow[categoryKey] = Number((Number(chartRow[categoryKey] || 0) + value).toFixed(2));
      chartRow.total = Number((chartRow.total + value).toFixed(2));
      rows.set(accountId, chartRow);
    }

    return {
      categories: Array.from(categories.values()),
      rows: Array.from(rows.values()).sort((a, b) => b.total - a.total),
      total: Array.from(rows.values()).reduce((sum, row) => sum + row.total, 0)
    };
  }, [data.accounts, data.categories, ledgerRows]);

  const saveTransaction = async () => {
    const payload = JSON.stringify({
      ...txDraft,
      amount: Number(txDraft.amount),
      categoryId: txDraft.categoryId || undefined,
      incomeSource: txDraft.type === "income" ? txDraft.incomeSource?.trim() || undefined : undefined
    });
    if (editingTx) {
      await mutate(`/api/transactions/${txDraft.id}`, { method: "PUT", body: payload });
    } else {
      await mutate("/api/transactions", { method: "POST", body: payload });
    }
    closeEntryModal();
  };

  const saveTransfer = async () => {
    const payload = JSON.stringify({ ...transferDraft, amount: Number(transferDraft.amount) });
    if (editingTransfer) {
      await mutate(`/api/transfers/${transferDraft.id}`, { method: "PUT", body: payload });
    } else {
      await mutate("/api/transfers", { method: "POST", body: payload });
    }
    closeEntryModal();
  };

  const deleteRow = async (row: LedgerRow) => {
    if (!window.confirm(`Delete ${row.label}?`)) return;
    await mutate(row.kind === "transaction" ? `/api/transactions/${row.id}` : `/api/transfers/${row.id}`, { method: "DELETE" });
  };

  const editRow = (row: LedgerRow) => {
    if (row.kind === "transaction") {
      setMode("transaction");
      setTxDraft({ ...row.original });
    } else {
      setMode("transfer");
      setTransferDraft({ ...row.original });
    }
    setEntryModalOpen(true);
  };

  const modalTitle = mode === "transaction" ? (editingTx ? "Edit Transaction" : "Add Transaction") : editingTransfer ? "Edit Transfer" : "Add Transfer";
  const saveLabel = mode === "transaction" ? (editingTx ? "Save Transaction" : "Add Transaction") : editingTransfer ? "Save Transfer" : "Add Transfer";
  const saveDisabled = mode === "transaction" ? !txDraft.accountId || !txDraft.amount : !transferDraft.amount || transferDraft.sourceAccountId === transferDraft.destinationAccountId;
  const chartHeight = Math.max(280, spendingChart.rows.length * 56 + 120);

  return (
    <div className="screen-stack transactions-screen">
      <Panel
        title={`Transactions Ledger (${ledgerRows.length})`}
        className="transactions-primary-panel"
        action={
          <div className="transactions-ledger-actions">
            {renderDateScopeControls("toolbar")}
            <Field label="Account">
              <select value={filters.accountId} onChange={(event) => setFilters({ ...filters, accountId: event.target.value })}>
                <option value="">All accounts</option>
                {data.accounts.map((account) => (
                  <option value={account.id} key={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </Field>
            {hasColumnFilters && (
              <button className="button ghost" onClick={clearAllFilters} type="button">
                <RotateCcw size={16} />
                Clear Filters
              </button>
            )}
            <button className="button primary" onClick={openAddModal} type="button">
              <PlusCircle size={16} />
              Add Transaction
            </button>
          </div>
        }
      >
        {ledgerRows.length ? (
          <div className="table-wrap transactions-table-wrap">
            <table className="transactions-ledger-table">
              <colgroup>
                <col className="transactions-date-col" />
                <col className="transactions-type-col" />
                <col className="transactions-account-col" />
                <col />
                <col className="transactions-category-col" />
                <col className="transactions-flags-col" />
                <col className="transactions-amount-col" />
                <col className="transactions-actions-col" />
              </colgroup>
              <thead>
                <tr>
                  <th>
                    {renderFilterHeader(
                      "Date",
                      "date",
                      renderDateScopeControls("popover")
                    )}
                  </th>
                  <th>
                    {renderFilterHeader(
                      "Type",
                      "type",
                      <Field label="Type">
                        <select value={filters.type} onChange={(event) => setFilters({ ...filters, type: event.target.value })}>
                          <option value="">All</option>
                          {[...transactionTypes, "transfer"].map((type) => (
                            <option value={type} key={type}>
                              {type.replace("_", " ")}
                            </option>
                          ))}
                        </select>
                      </Field>
                    )}
                  </th>
                  <th>
                    {renderFilterHeader(
                      "Account",
                      "account",
                      <Field label="Account">
                        <select value={filters.accountId} onChange={(event) => setFilters({ ...filters, accountId: event.target.value })}>
                          <option value="">All accounts</option>
                          {data.accounts.map((account) => (
                            <option value={account.id} key={account.id}>
                              {account.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    )}
                  </th>
                  <th>
                    {renderFilterHeader(
                      "Details",
                      "details",
                      <div className="form-grid">
                        <label className="search-field">
                          <Search size={16} />
                          <input value={filters.query} onChange={(event) => setFilters({ ...filters, query: event.target.value })} placeholder="Search notes, tags, accounts" />
                        </label>
                        <Field label="Tag">
                          <select value={filters.tagId} onChange={(event) => setFilters({ ...filters, tagId: event.target.value })}>
                            <option value="">All tags</option>
                            {data.tags.map((tag) => (
                              <option value={tag.id} key={tag.id}>
                                {tag.name}
                              </option>
                            ))}
                          </select>
                        </Field>
                      </div>
                    )}
                  </th>
                  <th>
                    {renderFilterHeader(
                      "Category",
                      "category",
                      <Field label="Category">
                        <select value={filters.categoryId} onChange={(event) => setFilters({ ...filters, categoryId: event.target.value })}>
                          <option value="">All categories</option>
                          {data.categories.map((category) => (
                            <option value={category.id} key={category.id}>
                              {category.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    )}
                  </th>
                  <th>
                    {renderFilterHeader(
                      "Flags",
                      "flags",
                      <div className="form-grid">
                        <Field label="Tax">
                          <select value={filters.tax} onChange={(event) => setFilters({ ...filters, tax: event.target.value })}>
                            <option value="">Any</option>
                            <option value="true">Tax relevant</option>
                            <option value="false">Not tax relevant</option>
                          </select>
                        </Field>
                        <Field label="Reviewed">
                          <select value={filters.reviewed} onChange={(event) => setFilters({ ...filters, reviewed: event.target.value })}>
                            <option value="">Any</option>
                            <option value="true">Reviewed</option>
                            <option value="false">Unreviewed</option>
                          </select>
                        </Field>
                        <Field label="Reconciled">
                          <select value={filters.reconciled} onChange={(event) => setFilters({ ...filters, reconciled: event.target.value })}>
                            <option value="">Any</option>
                            <option value="true">Reconciled</option>
                            <option value="false">Unreconciled</option>
                          </select>
                        </Field>
                        <Field label="Recurring">
                          <select value={filters.recurring} onChange={(event) => setFilters({ ...filters, recurring: event.target.value })}>
                            <option value="">Any</option>
                            <option value="true">Recurring</option>
                            <option value="false">Manual</option>
                          </select>
                        </Field>
                      </div>
                    )}
                  </th>
                  <th className="numeric">
                    {renderFilterHeader(
                      "Amount",
                      "amount",
                      <div className="form-grid">
                        <Field label="Minimum">
                          <input type="number" value={filters.min} onChange={(event) => setFilters({ ...filters, min: event.target.value })} />
                        </Field>
                        <Field label="Maximum">
                          <input type="number" value={filters.max} onChange={(event) => setFilters({ ...filters, max: event.target.value })} />
                        </Field>
                      </div>,
                      "right"
                    )}
                  </th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {ledgerRows.map((row) => {
                  const transaction = row.kind === "transaction" ? row.original : null;
                  const categoryLabel = transaction ? data.categories.find((category) => category.id === transaction.categoryId)?.name ?? "Uncategorized" : "Transfer";
                  return (
                    <tr key={`${row.kind}-${row.id}`}>
                      <td>{row.date}</td>
                      <td>
                        <StatusPill tone={row.type === "expense" ? "warn" : row.type === "income" ? "good" : "info"}>{row.type.replace("_", " ")}</StatusPill>
                      </td>
                      <td>
                        <strong>{row.account}</strong>
                      </td>
                      <td>
                        <strong>{row.label}</strong>
                        <span className="muted">{row.kind === "transaction" ? [transaction?.incomeSource, "Transaction"].filter(Boolean).join(" - ") : "Transfer"}</span>
                      </td>
                      <td>{categoryLabel}</td>
                      <td>
                        <div className="flag-row">
                          {transaction?.taxRelevant && <StatusPill tone="warn">tax</StatusPill>}
                          {transaction?.reviewed && <StatusPill tone="good">reviewed</StatusPill>}
                          {transaction?.reconciled && <StatusPill tone="info">reconciled</StatusPill>}
                          {transaction?.recurringRuleId && <StatusPill>recurring</StatusPill>}
                          {row.kind === "transfer" && <StatusPill tone="info">{row.original.status}</StatusPill>}
                        </div>
                      </td>
                      <td className="numeric">{currency(row.amount)}</td>
                      <td className="actions-cell transactions-action-cell">
                        {transaction && (
                          <button className="icon-button" onClick={() => mutate(`/api/transactions/${transaction.id}/duplicate`, { method: "POST", body: JSON.stringify({}) })} title="Duplicate transaction" aria-label={`Duplicate ${row.label}`} type="button">
                            <Copy size={15} />
                          </button>
                        )}
                        <button className="button small ghost" onClick={() => editRow(row)} title={row.kind === "transaction" ? "Edit Transaction" : "Edit Transfer"} type="button">
                          <Pencil size={15} />
                          {row.kind === "transaction" ? "Edit Transaction" : "Edit Transfer"}
                        </button>
                        <button className="icon-button danger" onClick={() => deleteRow(row)} title="Delete" aria-label={`Delete ${row.label}`} type="button">
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No transactions found" detail={`No ledger entries match ${dateScopeLabel}.`} />
        )}
      </Panel>

      <Panel
        title="Spending by Account and Category"
        action={<StatusPill tone="info">{selectedAccount ? `${selectedAccount.name} - ${dateScopeLabel}` : `All accounts - ${dateScopeLabel}`}</StatusPill>}
      >
        <div className="chart-box transaction-spending-chart">
          {spendingChart.rows.length ? (
            <ResponsiveContainer width="100%" height={chartHeight}>
              <BarChart data={spendingChart.rows} layout="vertical" margin={{ top: 8, right: 26, bottom: 8, left: 12 }}>
                <CartesianGrid stroke="#24303d" />
                <XAxis type="number" stroke="#8ea3b8" tickFormatter={(value) => currency(Number(value)).replace(".00", "")} />
                <YAxis type="category" dataKey="account" stroke="#8ea3b8" width={150} />
                <Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ background: "#0c1118", border: "1px solid #263447" }} />
                <Legend />
                {spendingChart.categories.map((category) => (
                  <Bar key={category.key} dataKey={category.key} name={category.name} stackId="spending" fill={category.color} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState title="No spending found" detail="Expense transactions matching the ledger filters will appear here." />
          )}
        </div>
      </Panel>

      {entryModalOpen && (
        <Modal
          title={modalTitle}
          onClose={closeEntryModal}
          footer={
            <>
              <button className="button ghost" onClick={closeEntryModal} type="button">
                Cancel
              </button>
              <button className="button primary" onClick={mode === "transaction" ? saveTransaction : saveTransfer} disabled={saveDisabled} type="button">
                <Save size={16} />
                {saveLabel}
              </button>
            </>
          }
        >
          {!editingTx && !editingTransfer && (
            <div className="segmented">
              <button className={mode === "transaction" ? "active" : ""} onClick={() => setMode("transaction")} type="button">
                Transaction
              </button>
              <button className={mode === "transfer" ? "active" : ""} onClick={() => setMode("transfer")} type="button">
                Transfer
              </button>
            </div>
          )}

          {mode === "transaction" ? (
            <div className="form-grid">
              <Field label="Date">
                <input type="date" value={txDraft.date} onChange={(event) => setTxDraft({ ...txDraft, date: event.target.value })} />
              </Field>
              <Field label="Type">
                <select value={txDraft.type} onChange={(event) => setTxDraft({ ...txDraft, type: event.target.value as TransactionType })}>
                  {transactionTypes.map((type) => (
                    <option value={type} key={type}>
                      {type.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Account">
                <select value={txDraft.accountId} onChange={(event) => setTxDraft({ ...txDraft, accountId: event.target.value })}>
                  {data.accounts.map((account) => (
                    <option value={account.id} key={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Amount">
                <input type="number" step="0.01" value={txDraft.amount} onChange={(event) => setTxDraft({ ...txDraft, amount: Number(event.target.value) })} />
              </Field>
              {txDraft.type === "income" && (
                <Field label="Income Source">
                  <input list="transaction-income-source-options" value={txDraft.incomeSource ?? ""} onChange={(event) => setTxDraft({ ...txDraft, incomeSource: event.target.value })} />
                </Field>
              )}
              <datalist id="transaction-income-source-options">
                {incomeSourceOptions.map((source) => (
                  <option value={source} key={source} />
                ))}
              </datalist>
              <Field label="Category">
                <select value={txDraft.categoryId ?? ""} onChange={(event) => setTxDraft({ ...txDraft, categoryId: event.target.value || undefined })}>
                  <option value="">Uncategorized</option>
                  {data.categories
                    .filter((category) => !category.archived)
                    .map((category) => (
                      <option value={category.id} key={category.id}>
                        {category.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Tags">
                <select multiple value={txDraft.tags} onChange={(event) => setTxDraft({ ...txDraft, tags: Array.from(event.target.selectedOptions, (option) => option.value) })}>
                  {data.tags.map((tag) => (
                    <option value={tag.id} key={tag.id}>
                      {tag.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Notes">
                <textarea rows={3} value={txDraft.notes} onChange={(event) => setTxDraft({ ...txDraft, notes: event.target.value })} />
              </Field>
              <div className="check-grid">
                <label className="check-row">
                  <input type="checkbox" checked={txDraft.taxRelevant} onChange={(event) => setTxDraft({ ...txDraft, taxRelevant: event.target.checked })} />
                  Tax relevant
                </label>
                <label className="check-row">
                  <input type="checkbox" checked={txDraft.reviewed} onChange={(event) => setTxDraft({ ...txDraft, reviewed: event.target.checked })} />
                  Reviewed
                </label>
                <label className="check-row">
                  <input type="checkbox" checked={txDraft.reconciled} onChange={(event) => setTxDraft({ ...txDraft, reconciled: event.target.checked })} />
                  Reconciled
                </label>
              </div>
            </div>
          ) : (
            <div className="form-grid">
              <Field label="Date">
                <input type="date" value={transferDraft.date} onChange={(event) => setTransferDraft({ ...transferDraft, date: event.target.value })} />
              </Field>
              <Field label="Source">
                <select value={transferDraft.sourceAccountId} onChange={(event) => setTransferDraft({ ...transferDraft, sourceAccountId: event.target.value })}>
                  {data.accounts.map((account) => (
                    <option value={account.id} key={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Destination">
                <select value={transferDraft.destinationAccountId} onChange={(event) => setTransferDraft({ ...transferDraft, destinationAccountId: event.target.value })}>
                  {data.accounts.map((account) => (
                    <option value={account.id} key={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Amount">
                <input type="number" step="0.01" value={transferDraft.amount} onChange={(event) => setTransferDraft({ ...transferDraft, amount: Number(event.target.value) })} />
              </Field>
              <Field label="Status">
                <select value={transferDraft.status} onChange={(event) => setTransferDraft({ ...transferDraft, status: event.target.value as Transfer["status"] })}>
                  <option value="scheduled">scheduled</option>
                  <option value="posted">posted</option>
                  <option value="reconciled">reconciled</option>
                </select>
              </Field>
              <Field label="Tags">
                <select multiple value={transferDraft.tags} onChange={(event) => setTransferDraft({ ...transferDraft, tags: Array.from(event.target.selectedOptions, (option) => option.value) })}>
                  {data.tags.map((tag) => (
                    <option value={tag.id} key={tag.id}>
                      {tag.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Notes">
                <textarea rows={3} value={transferDraft.notes} onChange={(event) => setTransferDraft({ ...transferDraft, notes: event.target.value })} />
              </Field>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
};
