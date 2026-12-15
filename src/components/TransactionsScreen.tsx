import type { LedgerMode } from "../App";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ListChecks, Plus, Search, SlidersHorizontal } from "lucide-react";
import type { MutateFinanceData } from "../api";
import type { AppData, Transaction, Transfer } from "../shared/types";
import { currency, monthKey, todayIso } from "../shared/finance";
import { describeEntry, supportsPayee } from "../shared/payees";
import { pageSizeFor, pageSizes, paginate } from "../shared/pagination";
import { EmptyState, Field, MonthPicker, Panel, StatusPill } from "./Common";
import { EntryForm } from "./EntryForm";
import { EntryIcon, SignedAmount, shortDate } from "./Visuals";
import { AssignPayee } from "./Payees";

type DateScopeMode = "month" | "range" | "all";

type DateRange = {
  start: string;
  end: string;
};

type TransactionFilters = {
  query: string;
  payeeId: string;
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
  payeeId: "",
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

const pageKey = "the-safe:ledger-size";
const keyOf = (row: LedgerRow) => row.kind + ":" + row.id;
const eligible = (row: LedgerRow) => row.kind === "transaction" && supportsPayee(row.original.type);
const pending = (row: LedgerRow) => row.kind === "transaction" && !row.original.reviewed;

export function TransactionsScreen({
  data,
  mutate,
  initialPeriod,
  initialMode,
  add,
  onAddChange
}: {
  data: AppData;
  mutate: MutateFinanceData;
  initialPeriod: string;
  initialMode: LedgerMode;
  add: boolean;
  onAddChange: (show: boolean) => void;
}) {
  const [period, setPeriod] = useState(initialPeriod);
  const [dateScopeMode, setDateScopeMode] = useState<DateScopeMode>(initialMode === "history" ? "all" : "month");
  const [dateRange, setDateRange] = useState<DateRange>(defaultDateRange);
  const [filters, setFilters] = useState({ ...emptyFilters, reviewed: initialMode === "review" ? "false" : "" });
  const [filterOpen, setFilterOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const [selecting, setSelecting] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [assign, setAssign] = useState(false);
  const [size, setSize] = useState(() => pageSizeFor(Number(localStorage.getItem(pageKey))));
  const [requested, setPage] = useState(1);
  const [inline, setInline] = useState(() => matchMedia("(min-width:1150px)").matches);
  useEffect(() => {
    const media = matchMedia("(min-width:1150px)");
    const update = () => setInline(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const resetSelection = () => {
    setSelected("");
    setChecked(new Set());
  };
  useEffect(() => {
    setPage(1);
    resetSelection();
  }, [filters, period, dateRange, dateScopeMode]);
  const review = filters.reviewed === "false";
  const filterCount = Object.values(filters).filter(Boolean).length;
  const dateScopeLabel =
    dateScopeMode === "month" ? formatPeriod(period) : dateScopeMode === "range" ? formatDateRange(dateRange) : "All history";
  const selectedAccount = data.accounts.find((account) => account.id === filters.accountId);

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

  const filterRows = useCallback(
    (data: AppData): LedgerRow[] => {
      const txRows: LedgerRow[] = data.transactions.map((transaction) => ({
        kind: "transaction",
        id: transaction.id,
        date: transaction.date,
        label: describeEntry(data, transaction),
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
            row.kind === "transaction" ? (data.categories.find((item) => item.id === row.original.categoryId)?.name ?? "") : "transfer";
          const tags = row.original.tags.map((tagId) => data.tags.find((tag) => tag.id === tagId)?.name ?? tagId).join(" ");
          return `${row.label} ${row.original.notes} ${row.account} ${row.type} ${category} ${tags}`.toLowerCase().includes(query);
        })
        .filter(
          (row) =>
            !filters.accountId ||
            (row.kind === "transaction"
              ? row.original.accountId === filters.accountId
              : row.original.sourceAccountId === filters.accountId || row.original.destinationAccountId === filters.accountId)
        )
        .filter(
          (row) =>
            !filters.payeeId ||
            (row.kind === "transaction" &&
              (filters.payeeId === "none"
                ? supportsPayee(row.original.type) && !row.original.payeeId
                : row.original.payeeId === filters.payeeId))
        )
        .filter((row) => !filters.categoryId || (row.kind === "transaction" && row.original.categoryId === filters.categoryId))
        .filter((row) => !filters.tagId || row.original.tags.includes(filters.tagId))
        .filter((row) => !filters.type || row.type === filters.type)
        .filter((row) => !filters.min || row.amount >= Number(filters.min))
        .filter((row) => !filters.max || row.amount <= Number(filters.max))
        .filter((row) => !filters.tax || (row.kind === "transaction" && String(row.original.taxRelevant) === filters.tax))
        .filter((row) => !filters.reviewed || (row.kind === "transaction" && String(row.original.reviewed) === filters.reviewed))
        .filter((row) => !filters.reconciled || (row.kind === "transaction" && String(row.original.reconciled) === filters.reconciled))
        .filter(
          (row) => !filters.recurring || (row.kind === "transaction" && String(Boolean(row.original.recurringRuleId)) === filters.recurring)
        )
        .sort((a, b) => b.date.localeCompare(a.date));
    },
    [dateRange, dateScopeMode, filters, period]
  );

  const ledgerRows = useMemo(() => filterRows(data), [filterRows, data]);
  const current = paginate(ledgerRows, size, requested);
  useEffect(() => {
    if (current.page !== requested) setPage(current.page);
  }, [current.page, requested]);
  const active = current.rows.find((row) => keyOf(row) === selected);
  const selectedRows = ledgerRows.flatMap((row) =>
    row.kind === "transaction" && checked.has(row.id) && eligible(row) ? [row.original] : []
  );
  const pageIds = current.rows.filter(eligible).map((row) => row.id);
  const pageChecked = pageIds.length > 0 && pageIds.every((id) => checked.has(id));
  const toggle = (ids: string[], check: boolean) => {
    const next = new Set(checked);
    ids.forEach((id) => (check ? next.add(id) : next.delete(id)));
    setChecked(next);
  };
  const changePage = (n: number) => {
    setSelected("");
    setPage(n);
    document.getElementById("ledger-tools")?.scrollIntoView({ block: "start" });
  };
  const nextEntry = (updated?: AppData) => {
    const index = ledgerRows.findIndex((row) => keyOf(row) === selected);
    const following = [...ledgerRows.slice(index + 1), ...ledgerRows.slice(0, index)].find(pending);
    const result = updated ? filterRows(updated) : ledgerRows;
    const nextIndex = following ? result.findIndex((row) => keyOf(row) === keyOf(following)) : -1;
    if (nextIndex < 0) return setSelected("");
    setPage(Math.floor(nextIndex / size) + 1);
    setSelected(keyOf(result[nextIndex]));
  };
  useEffect(() => {
    if (selected && inline) document.getElementById("entry-" + selected)?.scrollIntoView({ block: "nearest" });
  }, [selected, inline]);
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

  const chartHeight = Math.max(230, spendingChart.rows.length * 56 + 90);
  const setTab = (needsReview: boolean) => setFilters({ ...filters, reviewed: needsReview ? "false" : "" });
  return (
    <div className="screen-stack transactions-screen">
      <div className="ledger-header">
        {dateScopeMode === "month" ? (
          <div className="button-row">
            <button
              aria-label="Previous month"
              onClick={() => setPeriod(monthKey(new Date(Number(period.slice(0, 4)), Number(period.slice(5)) - 2, 1)))}
            >
              <ChevronLeft size={17} />
            </button>
            <MonthPicker value={period} onChange={setPeriod} />
            <button
              aria-label="Next month"
              onClick={() => setPeriod(monthKey(new Date(Number(period.slice(0, 4)), Number(period.slice(5)), 1)))}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        ) : (
          <button className="button" aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}>
            {dateScopeLabel}
          </button>
        )}
        <button className="button primary global-add" onClick={() => onAddChange(true)}>
          <Plus size={19} />
          Add entry
        </button>
      </div>
      <div className={"ledger-layout" + (active && inline ? " with-editor" : "")}>
        <div className="ledger">
          <div id="ledger-tools" className="ledger-tools">
            <label className="search-field">
              <Search size={19} />
              <input
                placeholder="Search transactions"
                aria-label="Search transactions"
                value={filters.query}
                onChange={(e) => setFilters({ ...filters, query: e.target.value })}
              />
            </label>
            <button className="button" aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}>
              <SlidersHorizontal size={18} />
              Filters{filterCount ? " (" + filterCount + ")" : ""}
            </button>
            <button
              className="button"
              aria-pressed={selecting}
              title="Select entries to assign a payee"
              onClick={() => {
                setSelecting(!selecting);
                resetSelection();
              }}
            >
              <ListChecks size={17} />
              {selecting ? "Done" : "Select"}
            </button>
          </div>
          {filterOpen && (
            <section className="panel filter-panel">
              <div className="segmented">
                {(["month", "range", "all"] as const).map((mode) => (
                  <button
                    key={mode}
                    aria-pressed={dateScopeMode === mode}
                    className={dateScopeMode === mode ? "active" : ""}
                    onClick={() => setDateScopeMode(mode)}
                  >
                    {mode === "all" ? "All history" : mode === "month" ? "Month" : "Range"}
                  </button>
                ))}
              </div>
              <div className="form-grid">
                {dateScopeMode === "range" && (
                  <>
                    <Field label="Start">
                      <input type="date" value={dateRange.start} onChange={(e) => setDateRange({ ...dateRange, start: e.target.value })} />
                    </Field>
                    <Field label="End">
                      <input type="date" value={dateRange.end} onChange={(e) => setDateRange({ ...dateRange, end: e.target.value })} />
                    </Field>
                  </>
                )}
                <Field label="Account">
                  <select value={filters.accountId} onChange={(e) => setFilters({ ...filters, accountId: e.target.value })}>
                    <option value="">All accounts</option>
                    {data.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Payee">
                  <select value={filters.payeeId} onChange={(e) => setFilters({ ...filters, payeeId: e.target.value })}>
                    <option value="">All payees</option>
                    <option value="none">Unassigned</option>
                    {data.payees.map((p) => (
                      <option value={p.id} key={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Category">
                  <select value={filters.categoryId} onChange={(e) => setFilters({ ...filters, categoryId: e.target.value })}>
                    <option value="">All categories</option>
                    {data.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Tag">
                  <select value={filters.tagId} onChange={(e) => setFilters({ ...filters, tagId: e.target.value })}>
                    <option value="">All tags</option>
                    {data.tags.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Type">
                  <select value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })}>
                    <option value="">All types</option>
                    {["expense", "income", "transfer", "refund", "adjustment", "investment_contribution"].map((t) => (
                      <option key={t} value={t}>
                        {t.replace("_", " ")}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Minimum">
                  <input type="number" value={filters.min} onChange={(e) => setFilters({ ...filters, min: e.target.value })} />
                </Field>
                <Field label="Maximum">
                  <input type="number" value={filters.max} onChange={(e) => setFilters({ ...filters, max: e.target.value })} />
                </Field>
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
              <div className="button-row">
                <button
                  className="button"
                  onClick={() => {
                    setDateScopeMode("month");
                    setPeriod(currentPeriod());
                    setDateRange(defaultDateRange());
                    setFilters(emptyFilters);
                  }}
                >
                  Clear filters
                </button>
                <button className="button primary" onClick={() => setFilterOpen(false)}>
                  Done
                </button>
              </div>
            </section>
          )}
          <div className="tabs">
            <button aria-pressed={!review} onClick={() => setTab(false)}>
              All entries
            </button>
            <button aria-pressed={review} onClick={() => setTab(true)}>
              Needs review <b>{ledgerRows.filter(pending).length}</b>
            </button>
          </div>
          {selecting && (
            <div className="selection-bar button-row">
              <label className="check-row">
                <input
                  type="checkbox"
                  disabled={!pageIds.length}
                  checked={pageChecked}
                  onChange={(e) => toggle(pageIds, e.target.checked)}
                />
                Page
              </label>
              <button className="text-btn" onClick={() => setChecked(new Set(ledgerRows.filter(eligible).map((row) => row.id)))}>
                All matching expenses & refunds
              </button>
              <button onClick={resetSelection}>Clear</button>
              <button className="button primary" disabled={!selectedRows.length} onClick={() => setAssign(true)}>
                Assign payee ({selectedRows.length})
              </button>
            </div>
          )}
          <div className="ledger-labels">
            <span>Transaction</span>
            <span>Account</span>
            <span>Amount</span>
          </div>
          {current.rows.map((row) => {
            const tx = row.kind === "transaction" ? row.original : undefined;
            const category = data.categories.find((c) => c.id === tx?.categoryId);
            const detail = tx
              ? [
                  tx.payeeId && tx.notes,
                  tx.incomeSource,
                  category?.name,
                  tx.type.replace("_", " "),
                  tx.taxRelevant && "Tax",
                  tx.reviewed && "Reviewed",
                  tx.reconciled && "Reconciled",
                  tx.recurringRuleId && "Recurring"
                ]
                  .filter(Boolean)
                  .join(" · ")
              : row.kind === "transfer"
                ? "Transfer · " + row.original.status
                : "";
            return (
              <div className="ledger-line" key={keyOf(row)} id={"entry-" + keyOf(row)}>
                {selecting && (
                  <input
                    type="checkbox"
                    aria-label={"Select " + row.label}
                    disabled={!eligible(row)}
                    checked={checked.has(row.id)}
                    onChange={(e) => toggle([row.id], e.target.checked)}
                  />
                )}
                <button className="ledger-entry" aria-pressed={selected === keyOf(row)} onClick={() => setSelected(keyOf(row))}>
                  <span className="ledger-name">
                    <EntryIcon entry={tx} data={data} />
                    <span>
                      <strong>{row.label}</strong>
                      <small>
                        {dateScopeMode === "month" ? shortDate(row.date) : formatDate(row.date)} · {detail}
                      </small>
                    </span>
                  </span>
                  <span className="ledger-account">{row.account}</span>
                  {tx ? <SignedAmount entry={tx} /> : <strong className="numeric">{currency(row.amount)}</strong>}
                </button>
              </div>
            );
          })}
          {!ledgerRows.length && <EmptyState title="No matching entries" detail={dateScopeLabel} />}
          <div className="pagination">
            <span aria-live="polite">
              {current.first}–{current.end} of {ledgerRows.length}
            </span>
            <label>
              Per page
              <select
                aria-label="Entries per page"
                value={size}
                onChange={(e) => {
                  const next = pageSizeFor(Number(e.target.value));
                  setSize(next);
                  localStorage.setItem(pageKey, String(next));
                  changePage(1);
                }}
              >
                {pageSizes.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <div>
              <button disabled={current.page === 1} aria-label="First page" onClick={() => changePage(1)}>
                <ChevronsLeft />
              </button>
              <button disabled={current.page === 1} aria-label="Previous page" onClick={() => changePage(current.page - 1)}>
                <ChevronLeft />
              </button>
              <span>
                {current.page} / {current.pages}
              </span>
              <button disabled={current.page === current.pages} aria-label="Next page" onClick={() => changePage(current.page + 1)}>
                <ChevronRight />
              </button>
              <button disabled={current.page === current.pages} aria-label="Last page" onClick={() => changePage(current.pages)}>
                <ChevronsRight />
              </button>
            </div>
          </div>
        </div>
        {active && (
          <EntryForm
            key={selected}
            data={data}
            mutate={mutate}
            entry={active}
            inline={inline}
            onClose={() => setSelected("")}
            onNext={nextEntry}
          />
        )}
      </div>
      {add && (
        <EntryForm
          data={data}
          mutate={mutate}
          onClose={() => onAddChange(false)}
          date={dateForCurrentScope()}
          accountId={filters.accountId || undefined}
          categoryId={filters.categoryId || undefined}
        />
      )}
      {assign && (
        <AssignPayee
          rows={selectedRows}
          mutate={mutate}
          data={data}
          close={(saved) => {
            setAssign(false);
            if (saved) {
              resetSelection();
              setSelecting(false);
            }
          }}
        />
      )}
      <Panel
        title="Spending by Account and Category"
        action={
          <StatusPill tone="info">
            {selectedAccount ? `${selectedAccount.name} - ${dateScopeLabel}` : `All accounts - ${dateScopeLabel}`}
          </StatusPill>
        }
      >
        <div className="chart-box transaction-spending-chart">
          {spendingChart.rows.length ? (
            <ResponsiveContainer width="100%" height={chartHeight}>
              <BarChart data={spendingChart.rows} layout="vertical" margin={{ top: 8, right: 26, bottom: 8, left: 12 }}>
                <CartesianGrid stroke="#24303d" />
                <XAxis type="number" stroke="#8ea3b8" tickFormatter={(value) => currency(Number(value)).replace(".00", "")} />
                <YAxis type="category" dataKey="account" stroke="#8ea3b8" width={150} />
                <Tooltip
                  formatter={(value) => currency(Number(value))}
                  contentStyle={{ background: "#0c1118", border: "1px solid #263447" }}
                />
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
    </div>
  );
}
