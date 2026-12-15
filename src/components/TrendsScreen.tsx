import { useEffect, useMemo, useState } from "react";
import { Save, X, ChevronDown, Search } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MutateFinanceData } from "../api";
import type { AppData } from "../shared/types";
import {
  currency,
  dataHistoryMonths,
  monthKey,
  monthlyCashFlow,
  monthlyAccountComparison,
  monthlyCategoryComparison,
  netWorthTimeline,
  recurringPreview,
  spendingByCategory,
  taxRelevantTransactions
} from "../shared/finance";
import { AsyncButton, EmptyState, Field, MetricCard, Panel } from "./Common";

const fallbackCategoryColors = ["#22d3ee", "#f59e0b", "#f472b6", "#60a5fa", "#34d399", "#fb7185", "#a78bfa", "#2dd4bf"];
const fallbackAccountColors = ["#60a5fa", "#34d399", "#f59e0b", "#f472b6", "#22d3ee", "#fb7185", "#a78bfa", "#2dd4bf"];
const trendsPreferencesKey = "the-safe:trends-preferences:v1";

type RangeSelection = "1" | "3" | "6" | "12" | "18" | "all";
type ComparisonChartType = "bar" | "line";

type TrendsPreferences = {
  trendRange?: RangeSelection;
  comparisonRange?: RangeSelection;
  comparisonChartType?: ComparisonChartType;
  period?: string;
  selectedCategoryIds?: string[];
  selectedAccountIds?: string[];
};

const formatDelta = (value: number) => {
  if (value === 0) return "$0.00";
  return `${value > 0 ? "+" : ""}${currency(value)}`;
};

const isRangeSelection = (value: unknown): value is RangeSelection =>
  value === "1" || value === "3" || value === "6" || value === "12" || value === "18" || value === "all";

const isComparisonChartType = (value: unknown): value is ComparisonChartType => value === "bar" || value === "line";

const readTrendsPreferences = (): TrendsPreferences => {
  try {
    const raw = window.localStorage.getItem(trendsPreferencesKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as TrendsPreferences;
    return {
      trendRange: isRangeSelection(parsed.trendRange) ? parsed.trendRange : undefined,
      comparisonRange: isRangeSelection(parsed.comparisonRange) ? parsed.comparisonRange : undefined,
      comparisonChartType: isComparisonChartType(parsed.comparisonChartType) ? parsed.comparisonChartType : undefined,
      period: typeof parsed.period === "string" ? parsed.period : undefined,
      selectedCategoryIds: Array.isArray(parsed.selectedCategoryIds) ? parsed.selectedCategoryIds.map(String) : undefined,
      selectedAccountIds: Array.isArray(parsed.selectedAccountIds) ? parsed.selectedAccountIds.map(String) : undefined
    };
  } catch {
    return {};
  }
};

export const TrendsScreen = ({ data, mutate }: { data: AppData; mutate: MutateFinanceData }) => {
  const [categoryQuery, setCategoryQuery] = useState("");
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [initialPreferences] = useState(readTrendsPreferences);
  const [trendRange, setTrendRange] = useState<RangeSelection>(() => initialPreferences.trendRange ?? "12");
  const [comparisonRange, setComparisonRange] = useState<RangeSelection>(() => initialPreferences.comparisonRange ?? "12");
  const [comparisonChartType, setComparisonChartType] = useState<ComparisonChartType>(
    () => initialPreferences.comparisonChartType ?? "bar"
  );
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>(() => initialPreferences.selectedCategoryIds ?? []);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>(() => initialPreferences.selectedAccountIds ?? []);
  const [categorySelectionInitialized, setCategorySelectionInitialized] = useState(() =>
    Array.isArray(initialPreferences.selectedCategoryIds)
  );
  const [accountSelectionInitialized, setAccountSelectionInitialized] = useState(() =>
    Array.isArray(initialPreferences.selectedAccountIds)
  );
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, string>>({});
  const [period, setPeriod] = useState(() => initialPreferences.period ?? monthKey(new Date()));
  const historyMonths = useMemo(() => dataHistoryMonths(data), [data]);
  const trendMonths = trendRange === "all" ? historyMonths : Number(trendRange);
  const comparisonMonths = comparisonRange === "all" ? historyMonths : Number(comparisonRange);
  const netWorth = useMemo(() => netWorthTimeline(data, trendMonths), [data, trendMonths]);
  const cashFlow = useMemo(() => monthlyCashFlow(data, trendMonths), [data, trendMonths]);
  const spending = useMemo(() => spendingByCategory(data, period), [data, period]);
  const comparableCategories = useMemo(
    () => data.categories.filter((category) => !category.archived && ["expense", "general", "tax"].includes(category.type)),
    [data.categories]
  );
  const comparableAccounts = useMemo(() => data.accounts.filter((account) => !account.archived), [data.accounts]);
  const categoryById = useMemo(() => new Map(data.categories.map((category) => [category.id, category])), [data.categories]);
  const accountById = useMemo(() => new Map(data.accounts.map((account) => [account.id, account])), [data.accounts]);
  const categoryColorById = useMemo(
    () =>
      new Map(
        comparableCategories.map((category, index) => [
          category.id,
          category.color || fallbackCategoryColors[index % fallbackCategoryColors.length]
        ])
      ),
    [comparableCategories]
  );
  const accountColorById = useMemo(
    () => new Map(comparableAccounts.map((account, index) => [account.id, fallbackAccountColors[index % fallbackAccountColors.length]])),
    [comparableAccounts]
  );
  const defaultComparisonCategoryIds = useMemo(() => {
    const categoryIds = comparableCategories.map((category) => category.id);
    const rows = monthlyCategoryComparison(data, categoryIds, comparisonMonths);
    const totals = new Map(
      categoryIds.map((categoryId) => [categoryId, rows.reduce((sum, row) => sum + (row.categoryTotals[categoryId] ?? 0), 0)])
    );
    const ranked = [...categoryIds].sort((left, right) => (totals.get(right) ?? 0) - (totals.get(left) ?? 0));
    const categoriesWithSpend = ranked.filter((categoryId) => (totals.get(categoryId) ?? 0) > 0);
    return (categoriesWithSpend.length ? categoriesWithSpend : ranked).slice(0, 4);
  }, [comparableCategories, comparisonMonths, data]);
  const defaultComparisonAccountIds = useMemo(() => {
    const accountIds = comparableAccounts.map((account) => account.id);
    const rows = monthlyAccountComparison(data, accountIds, comparisonMonths);
    const totals = new Map(
      accountIds.map((accountId) => [accountId, rows.reduce((sum, row) => sum + (row.accountTotals[accountId] ?? 0), 0)])
    );
    const ranked = [...accountIds].sort((left, right) => (totals.get(right) ?? 0) - (totals.get(left) ?? 0));
    const accountsWithSpend = ranked.filter((accountId) => (totals.get(accountId) ?? 0) > 0);
    return (accountsWithSpend.length ? accountsWithSpend : ranked).slice(0, 4);
  }, [comparableAccounts, comparisonMonths, data]);
  const comparisonRows = useMemo(
    () => monthlyCategoryComparison(data, selectedCategoryIds, comparisonMonths),
    [comparisonMonths, data, selectedCategoryIds]
  );
  const accountComparisonRows = useMemo(
    () => monthlyAccountComparison(data, selectedAccountIds, comparisonMonths),
    [comparisonMonths, data, selectedAccountIds]
  );
  const comparisonChartRows = useMemo(
    () =>
      comparisonRows.map((row) => ({
        month: row.month,
        label: row.label,
        compactLabel: row.compactLabel,
        total: row.total,
        ...row.categoryTotals
      })),
    [comparisonRows]
  );
  const accountComparisonChartRows = useMemo(
    () =>
      accountComparisonRows.map((row) => ({
        month: row.month,
        label: row.label,
        compactLabel: row.compactLabel,
        total: row.total,
        ...row.accountTotals
      })),
    [accountComparisonRows]
  );
  const reviewNotesByMonth = useMemo(
    () => new Map((data.monthlyReviews ?? []).filter((review) => !review.deletedAt).map((review) => [review.month, review.notes])),
    [data.monthlyReviews]
  );
  const taxTotal = taxRelevantTransactions(data, new Date(`${period}-01T00:00:00`).getFullYear()).reduce(
    (sum, transaction) => sum + transaction.amount,
    0
  );
  const projections = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of recurringPreview(data.recurringRules, 90)) {
      const accountId = item.destinationAccountId || item.accountId || "unassigned";
      totals.set(accountId, (totals.get(accountId) ?? 0) + item.amount);
    }
    return Array.from(totals.entries()).map(([accountId, amount]) => ({
      account: data.accounts.find((item) => item.id === accountId)?.name ?? "Unassigned",
      amount: Number(amount.toFixed(2))
    }));
  }, [data]);

  const incomeTotal = cashFlow.reduce((sum, item) => sum + item.income, 0);
  const spendingTotal = cashFlow.reduce((sum, item) => sum + item.spending, 0);

  useEffect(() => {
    const availableCategoryIds = new Set(comparableCategories.map((category) => category.id));
    if (!categorySelectionInitialized) {
      setSelectedCategoryIds(defaultComparisonCategoryIds);
      setCategorySelectionInitialized(true);
      return;
    }
    setSelectedCategoryIds((current) => {
      const retained = current.filter((categoryId) => availableCategoryIds.has(categoryId));
      return retained.length === current.length ? current : retained;
    });
  }, [categorySelectionInitialized, comparableCategories, defaultComparisonCategoryIds]);

  useEffect(() => {
    const availableAccountIds = new Set(comparableAccounts.map((account) => account.id));
    if (!accountSelectionInitialized) {
      setSelectedAccountIds(defaultComparisonAccountIds);
      setAccountSelectionInitialized(true);
      return;
    }
    setSelectedAccountIds((current) => {
      const retained = current.filter((accountId) => availableAccountIds.has(accountId));
      return retained.length === current.length ? current : retained;
    });
  }, [accountSelectionInitialized, comparableAccounts, defaultComparisonAccountIds]);

  useEffect(() => {
    setReviewDrafts((current) => {
      const next = { ...current };
      comparisonRows.forEach((row) => {
        next[row.month] ??= reviewNotesByMonth.get(row.month) ?? "";
      });
      return next;
    });
  }, [comparisonRows, reviewNotesByMonth]);

  useEffect(() => {
    if (!categorySelectionInitialized || !accountSelectionInitialized) return;
    window.localStorage.setItem(
      trendsPreferencesKey,
      JSON.stringify({
        trendRange,
        comparisonRange,
        comparisonChartType,
        period,
        selectedCategoryIds,
        selectedAccountIds
      } satisfies TrendsPreferences)
    );
  }, [
    accountSelectionInitialized,
    categorySelectionInitialized,
    comparisonChartType,
    comparisonRange,
    period,
    selectedAccountIds,
    selectedCategoryIds,
    trendRange
  ]);

  const toggleComparisonCategory = (categoryId: string) => {
    setSelectedCategoryIds((current) =>
      current.includes(categoryId) ? current.filter((item) => item !== categoryId) : [...current, categoryId]
    );
  };

  const toggleComparisonAccount = (accountId: string) => {
    setSelectedAccountIds((current) =>
      current.includes(accountId) ? current.filter((item) => item !== accountId) : [...current, accountId]
    );
  };

  const saveMonthlyReview = (month: string) =>
    mutate("/api/monthly-reviews", {
      method: "POST",
      body: JSON.stringify({ month, notes: reviewDrafts[month] ?? "" })
    });

  return (
    <div className="screen-stack">
      <div className="toolbar-panel">
        <Field label="Range">
          <select value={trendRange} onChange={(event) => setTrendRange(event.target.value as RangeSelection)}>
            <option value="1">Current month</option>
            <option value="3">Last 3 months</option>
            <option value="6">Last 6 months</option>
            <option value="12">Last 12 months</option>
            <option value="all">All History</option>
          </select>
        </Field>
        <Field label="Category Month">
          <input type="month" value={period} onChange={(event) => setPeriod(event.target.value)} />
        </Field>
      </div>

      <div className="metric-grid">
        <MetricCard label="Range income" value={incomeTotal} tone="green" />
        <MetricCard label="Range spending" value={spendingTotal} tone="amber" />
        <MetricCard label="Net cash flow" value={incomeTotal - spendingTotal} tone="teal" />
        <MetricCard label="Tax-marked total" value={taxTotal} tone="magenta" />
      </div>

      <Panel
        title="Monthly Category Comparison"
        className="monthly-comparison-panel"
        action={
          <div className="monthly-comparison-actions">
            <Field label="Comparison Range">
              <select value={comparisonRange} onChange={(event) => setComparisonRange(event.target.value as RangeSelection)}>
                <option value="3">Last 3 months</option>
                <option value="6">Last 6 months</option>
                <option value="12">Last 12 months</option>
                <option value="18">Last 18 months</option>
                <option value="all">All History</option>
              </select>
            </Field>
            <Field label="Graph Type">
              <select value={comparisonChartType} onChange={(event) => setComparisonChartType(event.target.value as ComparisonChartType)}>
                <option value="bar">Bars</option>
                <option value="line">Lines</option>
              </select>
            </Field>
          </div>
        }
      >
        <div className="monthly-comparison-layout">
          <div className="category-tools">
            <div
              className="category-picker"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setCategoryOpen(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setCategoryOpen(false);
                  e.currentTarget.querySelector("button")?.focus();
                }
              }}
            >
              <button
                className="button"
                aria-expanded={categoryOpen}
                onClick={() => {
                  setCategoryQuery("");
                  setCategoryOpen(!categoryOpen);
                }}
              >
                Categories ({selectedCategoryIds.length}) <ChevronDown size={16} />
              </button>
              {categoryOpen && (
                <div
                  className="popover category-menu"
                  onMouseDown={(e) => {
                    if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
                  }}
                >
                  <label className="search-field">
                    <Search size={17} />
                    <input
                      autoFocus
                      aria-label="Search categories"
                      placeholder="Search categories"
                      value={categoryQuery}
                      onChange={(e) => setCategoryQuery(e.target.value)}
                    />
                  </label>
                  <div className="button-row">
                    <button className="text-btn" onClick={() => setSelectedCategoryIds(comparableCategories.map((c) => c.id))}>
                      Select all
                    </button>
                    <button className="text-btn" onClick={() => setSelectedCategoryIds([])}>
                      Clear selection
                    </button>
                  </div>
                  <div className="category-options">
                    {comparableCategories
                      .filter((c) => c.name.toLowerCase().includes(categoryQuery.trim().toLowerCase()))
                      .map((c) => (
                        <label className={"check-row" + (selectedCategoryIds.includes(c.id) ? " highlight" : "")} key={c.id}>
                          <input
                            type="checkbox"
                            checked={selectedCategoryIds.includes(c.id)}
                            onChange={() => toggleComparisonCategory(c.id)}
                          />
                          <span className="swatch" style={{ background: categoryColorById.get(c.id) }} />
                          {c.name}
                        </label>
                      ))}
                  </div>
                  <button className="button primary" onClick={() => setCategoryOpen(false)}>
                    Done
                  </button>
                </div>
              )}
            </div>
            {selectedCategoryIds.map((id) => (
              <button
                className="tag-chip"
                key={id}
                aria-label={"Remove " + categoryById.get(id)?.name}
                onClick={() => toggleComparisonCategory(id)}
              >
                <span className="swatch" style={{ background: categoryColorById.get(id) }} />
                {categoryById.get(id)?.name}
                <X size={14} />
              </button>
            ))}
          </div>

          <div className="chart-box monthly-comparison-chart">
            {selectedCategoryIds.length ? (
              <ResponsiveContainer width="100%" height={340}>
                {comparisonChartType === "bar" ? (
                  <BarChart data={comparisonChartRows} margin={{ top: 16, right: 24, left: 8, bottom: 8 }}>
                    <CartesianGrid stroke="#24303d" strokeDasharray="4 8" vertical={false} />
                    <XAxis
                      dataKey="compactLabel"
                      stroke="#8ea3b8"
                      tickLine={false}
                      axisLine={{ stroke: "#334155" }}
                      tickMargin={12}
                      minTickGap={14}
                    />
                    <YAxis
                      stroke="#8ea3b8"
                      tickLine={false}
                      axisLine={{ stroke: "#334155" }}
                      tickMargin={10}
                      width={78}
                      tickFormatter={(value) => currency(Number(value)).replace(".00", "")}
                    />
                    <Tooltip
                      formatter={(value, name) => [currency(Number(value)), categoryById.get(String(name))?.name ?? String(name)]}
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.label ?? ""}
                      contentStyle={{ background: "#0c1118", border: "1px solid #263447", borderRadius: 8 }}
                    />
                    {selectedCategoryIds.map((categoryId) => (
                      <Bar
                        key={categoryId}
                        dataKey={categoryId}
                        name={categoryById.get(categoryId)?.name ?? "Category"}
                        fill={categoryColorById.get(categoryId) ?? "#22d3ee"}
                        radius={[4, 4, 0, 0]}
                      />
                    ))}
                  </BarChart>
                ) : (
                  <LineChart data={comparisonChartRows} margin={{ top: 16, right: 24, left: 8, bottom: 8 }}>
                    <CartesianGrid stroke="#24303d" strokeDasharray="4 8" vertical={false} />
                    <XAxis
                      dataKey="compactLabel"
                      stroke="#8ea3b8"
                      tickLine={false}
                      axisLine={{ stroke: "#334155" }}
                      tickMargin={12}
                      minTickGap={14}
                    />
                    <YAxis
                      stroke="#8ea3b8"
                      tickLine={false}
                      axisLine={{ stroke: "#334155" }}
                      tickMargin={10}
                      width={78}
                      tickFormatter={(value) => currency(Number(value)).replace(".00", "")}
                    />
                    <Tooltip
                      formatter={(value, name) => [currency(Number(value)), categoryById.get(String(name))?.name ?? String(name)]}
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.label ?? ""}
                      contentStyle={{ background: "#0c1118", border: "1px solid #263447", borderRadius: 8 }}
                    />
                    {selectedCategoryIds.map((categoryId) => (
                      <Line
                        key={categoryId}
                        type="monotone"
                        dataKey={categoryId}
                        name={categoryById.get(categoryId)?.name ?? "Category"}
                        stroke={categoryColorById.get(categoryId) ?? "#22d3ee"}
                        strokeWidth={3}
                        dot={{ r: 4, strokeWidth: 2, fill: "#0c1118" }}
                        activeDot={{ r: 6, strokeWidth: 2, fill: "#0c1118" }}
                      />
                    ))}
                  </LineChart>
                )}
              </ResponsiveContainer>
            ) : (
              <EmptyState title="No categories selected" detail="Choose categories from the dropdown to compare spending." />
            )}
          </div>

          <div className="table-wrap monthly-comparison-table-wrap">
            <table className="monthly-comparison-table">
              <thead>
                <tr>
                  <th>Month</th>
                  {selectedCategoryIds.map((categoryId) => (
                    <th className="numeric" key={categoryId}>
                      {categoryById.get(categoryId)?.name ?? "Category"}
                    </th>
                  ))}
                  <th className="numeric">Total</th>
                  <th className="numeric">MoM</th>
                  <th>Monthly Notes</th>
                </tr>
              </thead>
              <tbody>
                {comparisonRows.map((row, index) => {
                  const previous = comparisonRows[index - 1];
                  const delta = previous ? Number((row.total - previous.total).toFixed(2)) : 0;
                  return (
                    <tr key={row.month}>
                      <td>
                        <strong>{row.label}</strong>
                      </td>
                      {selectedCategoryIds.map((categoryId) => (
                        <td className="numeric" key={categoryId}>
                          {currency(row.categoryTotals[categoryId] ?? 0)}
                        </td>
                      ))}
                      <td className="numeric">{currency(row.total)}</td>
                      <td className={`numeric monthly-delta ${delta > 0 ? "up" : delta < 0 ? "down" : ""}`}>{formatDelta(delta)}</td>
                      <td className="monthly-note-cell">
                        <textarea
                          rows={2}
                          value={reviewDrafts[row.month] ?? reviewNotesByMonth.get(row.month) ?? ""}
                          onChange={(event) => setReviewDrafts((current) => ({ ...current, [row.month]: event.target.value }))}
                        />
                        <AsyncButton
                          className="icon-button"
                          onClick={() => saveMonthlyReview(row.month)}
                          title={`Save note for ${row.label}`}
                          aria-label={`Save note for ${row.label}`}
                        >
                          <Save size={15} />
                        </AsyncButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </Panel>

      <Panel title="Monthly Account Comparison" className="monthly-comparison-panel">
        <div className="monthly-comparison-layout">
          <div className="monthly-category-selector" aria-label="Comparison accounts">
            {comparableAccounts.map((account) => {
              const selected = selectedAccountIds.includes(account.id);
              return (
                <label className={`monthly-category-toggle ${selected ? "active" : ""}`} key={account.id}>
                  <input type="checkbox" checked={selected} onChange={() => toggleComparisonAccount(account.id)} />
                  <span className="legend-swatch" style={{ background: accountColorById.get(account.id) }} />
                  <span>{account.name}</span>
                </label>
              );
            })}
          </div>

          <div className="chart-box monthly-comparison-chart">
            {selectedAccountIds.length ? (
              <ResponsiveContainer width="100%" height={320}>
                {comparisonChartType === "bar" ? (
                  <BarChart data={accountComparisonChartRows} margin={{ top: 16, right: 24, left: 8, bottom: 8 }}>
                    <CartesianGrid stroke="#24303d" strokeDasharray="4 8" vertical={false} />
                    <XAxis
                      dataKey="compactLabel"
                      stroke="#8ea3b8"
                      tickLine={false}
                      axisLine={{ stroke: "#334155" }}
                      tickMargin={12}
                      minTickGap={14}
                    />
                    <YAxis
                      stroke="#8ea3b8"
                      tickLine={false}
                      axisLine={{ stroke: "#334155" }}
                      tickMargin={10}
                      width={78}
                      tickFormatter={(value) => currency(Number(value)).replace(".00", "")}
                    />
                    <Tooltip
                      formatter={(value, name) => [currency(Number(value)), accountById.get(String(name))?.name ?? String(name)]}
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.label ?? ""}
                      contentStyle={{ background: "#0c1118", border: "1px solid #263447", borderRadius: 8 }}
                    />
                    {selectedAccountIds.map((accountId) => (
                      <Bar
                        key={accountId}
                        dataKey={accountId}
                        name={accountById.get(accountId)?.name ?? "Account"}
                        fill={accountColorById.get(accountId) ?? "#60a5fa"}
                        radius={[4, 4, 0, 0]}
                      />
                    ))}
                  </BarChart>
                ) : (
                  <LineChart data={accountComparisonChartRows} margin={{ top: 16, right: 24, left: 8, bottom: 8 }}>
                    <CartesianGrid stroke="#24303d" strokeDasharray="4 8" vertical={false} />
                    <XAxis
                      dataKey="compactLabel"
                      stroke="#8ea3b8"
                      tickLine={false}
                      axisLine={{ stroke: "#334155" }}
                      tickMargin={12}
                      minTickGap={14}
                    />
                    <YAxis
                      stroke="#8ea3b8"
                      tickLine={false}
                      axisLine={{ stroke: "#334155" }}
                      tickMargin={10}
                      width={78}
                      tickFormatter={(value) => currency(Number(value)).replace(".00", "")}
                    />
                    <Tooltip
                      formatter={(value, name) => [currency(Number(value)), accountById.get(String(name))?.name ?? String(name)]}
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.label ?? ""}
                      contentStyle={{ background: "#0c1118", border: "1px solid #263447", borderRadius: 8 }}
                    />
                    {selectedAccountIds.map((accountId) => (
                      <Line
                        key={accountId}
                        type="monotone"
                        dataKey={accountId}
                        name={accountById.get(accountId)?.name ?? "Account"}
                        stroke={accountColorById.get(accountId) ?? "#60a5fa"}
                        strokeWidth={3}
                        dot={{ r: 4, strokeWidth: 2, fill: "#0c1118" }}
                        activeDot={{ r: 6, strokeWidth: 2, fill: "#0c1118" }}
                      />
                    ))}
                  </LineChart>
                )}
              </ResponsiveContainer>
            ) : (
              <EmptyState title="No accounts selected" detail="Select at least one account to compare monthly spending." />
            )}
          </div>

          <div className="table-wrap monthly-comparison-table-wrap">
            <table className="monthly-account-comparison-table">
              <thead>
                <tr>
                  <th>Month</th>
                  {selectedAccountIds.map((accountId) => (
                    <th className="numeric" key={accountId}>
                      {accountById.get(accountId)?.name ?? "Account"}
                    </th>
                  ))}
                  <th className="numeric">Total</th>
                  <th className="numeric">MoM</th>
                </tr>
              </thead>
              <tbody>
                {accountComparisonRows.map((row, index) => {
                  const previous = accountComparisonRows[index - 1];
                  const delta = previous ? Number((row.total - previous.total).toFixed(2)) : 0;
                  return (
                    <tr key={row.month}>
                      <td>
                        <strong>{row.label}</strong>
                      </td>
                      {selectedAccountIds.map((accountId) => (
                        <td className="numeric" key={accountId}>
                          {currency(row.accountTotals[accountId] ?? 0)}
                        </td>
                      ))}
                      <td className="numeric">{currency(row.total)}</td>
                      <td className={`numeric monthly-delta ${delta > 0 ? "up" : delta < 0 ? "down" : ""}`}>{formatDelta(delta)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </Panel>

      <div className="dashboard-grid">
        <Panel title="Net Worth Trend" className="span-full trends-net-worth-panel">
          <div className="chart-box trends-net-worth-chart">
            <ResponsiveContainer width="100%" height={320}>
              <AreaChart data={netWorth} margin={{ top: 14, right: 28, left: 10, bottom: 12 }}>
                <defs>
                  <linearGradient id="netWorthFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.42} />
                    <stop offset="95%" stopColor="var(--accent)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#24303d" strokeDasharray="4 8" vertical={false} />
                <XAxis dataKey="month" stroke="#8ea3b8" tickLine={false} axisLine={{ stroke: "#334155" }} tickMargin={12} minTickGap={18} />
                <YAxis
                  stroke="#8ea3b8"
                  tickLine={false}
                  axisLine={{ stroke: "#334155" }}
                  tickMargin={10}
                  width={68}
                  tickFormatter={(value) => `$${Math.round(Number(value) / 1000)}k`}
                />
                <Tooltip
                  formatter={(value) => currency(Number(value))}
                  contentStyle={{ background: "#0c1118", border: "1px solid #263447" }}
                />
                <Area
                  type="monotone"
                  dataKey="netWorth"
                  stroke="var(--accent)"
                  fill="url(#netWorthFill)"
                  strokeWidth={3}
                  dot={false}
                  activeDot={{ r: 5 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Income Vs Spending" className="span-2">
          <div className="chart-box">
            <ResponsiveContainer width="100%" height={270}>
              <BarChart data={cashFlow}>
                <CartesianGrid stroke="#24303d" />
                <XAxis dataKey="month" stroke="#8ea3b8" />
                <YAxis stroke="#8ea3b8" />
                <Tooltip
                  formatter={(value) => currency(Number(value))}
                  contentStyle={{ background: "#0c1118", border: "1px solid #263447" }}
                />
                <Bar dataKey="income" fill="#34d399" radius={[4, 4, 0, 0]} />
                <Bar dataKey="spending" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Savings Rate">
          <div className="chart-box compact">
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={cashFlow}>
                <CartesianGrid stroke="#24303d" />
                <XAxis dataKey="month" stroke="#8ea3b8" />
                <YAxis stroke="#8ea3b8" />
                <Tooltip
                  formatter={(value) => `${Number(value).toFixed(1)}%`}
                  contentStyle={{ background: "#0c1118", border: "1px solid #263447" }}
                />
                <Line dataKey="savingsRate" stroke="#f472b6" strokeWidth={3} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Spending by Category" className="trends-category-panel">
          <div className="table-wrap trends-category-table-wrap">
            <table className="trends-category-table">
              <colgroup>
                <col />
                <col className="trends-category-amount-col" />
              </colgroup>
              <tbody>
                {spending.map((item) => (
                  <tr key={item.categoryId}>
                    <td>{item.name}</td>
                    <td className="numeric">{currency(item.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Projected Recurring Balances" className="span-2">
          <div className="chart-box compact">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={projections} margin={{ top: 8, right: 22, left: 6, bottom: 4 }}>
                <CartesianGrid stroke="#24303d" />
                <XAxis dataKey="account" stroke="#8ea3b8" />
                <YAxis stroke="#8ea3b8" />
                <Tooltip
                  formatter={(value) => currency(Number(value))}
                  contentStyle={{ background: "#0c1118", border: "1px solid #263447" }}
                />
                <Bar dataKey="amount" fill="#60a5fa" radius={[4, 4, 0, 0]} barSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>
    </div>
  );
};
