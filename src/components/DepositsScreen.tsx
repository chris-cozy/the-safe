import { Engraving } from "./Visuals";
import { CheckCircle2, Info } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Copy, Pencil, Plus, PlusCircle, Save, Trash2 } from "lucide-react";
import type { MutateFinanceData } from "../api";
import { newAllocationId } from "../allocationId";
import type { AllocationType, AppData, Category, Transaction } from "../shared/types";
import { calculateSplitAllocations, currency, monthKey, todayIso } from "../shared/finance";
import { AsyncButton, EmptyState, Field, MetricCard, Modal, Panel, StatusPill } from "./Common";

type AllocationDraft = {
  id: string;
  destinationAccountId: string;
  allocationType: AllocationType;
  allocationValue: number;
};

type DepositDraft = {
  date: string;
  incomeSource: string;
  totalAmount: number;
  categoryId?: string;
  tags: string[];
  notes: string;
  taxRelevant: boolean;
  reviewed: boolean;
  reconciled: boolean;
  allocations: AllocationDraft[];
};

type SourceTotal = {
  source: string;
  periodTotal: number;
  historyTotal: number;
  count: number;
};

type DepositEvent = {
  id: string;
  date: string;
  source: string;
  total: number;
  notes: string;
  accountNames: string[];
  transactions: Transaction[];
};

const chartColors = ["#22d3ee", "#34d399", "#f59e0b", "#f472b6", "#60a5fa", "#a78bfa", "#fb7185", "#2dd4bf"];
const chartColor = (index: number) => chartColors[index % chartColors.length];
const splitColor = (i: number) => (i === 0 ? "var(--accent)" : ["#c5a1fa", "#79bcff", "#fbbf69", "#fb91bc", "#6dd4b1"][(i - 1) % 5]);
const sourceName = (transaction: Transaction) => transaction.incomeSource?.trim() || "Unspecified";
const currentMonthStart = () => `${monthKey(new Date())}-01`;
const timestampValue = (value?: string) => (value ? new Date(value).getTime() || 0 : 0);
const newestCategory = (categories: Category[]) =>
  [...categories].sort(
    (a, b) => timestampValue(b.createdAt || b.updatedAt) - timestampValue(a.createdAt || a.updatedAt) || a.name.localeCompare(b.name)
  )[0];

const defaultDepositCategoryId = (categories: Category[]) => {
  const activeCategories = categories.filter((category) => !category.archived);
  return newestCategory(activeCategories.filter((category) => category.type === "income"))?.id ?? newestCategory(activeCategories)?.id;
};

const blankDeposit = (data: AppData): DepositDraft => ({
  date: todayIso(),
  incomeSource: "",
  totalAmount: 0,
  categoryId: defaultDepositCategoryId(data.categories),
  tags: [],
  notes: "",
  taxRelevant: true,
  reviewed: false,
  reconciled: false,
  allocations: [
    {
      id: newAllocationId(),
      destinationAccountId: data.accounts.find((account) => !account.archived)?.id ?? data.accounts[0]?.id ?? "",
      allocationType: "percentage",
      allocationValue: 100
    }
  ]
});

const sumTransactions = (transactions: Transaction[]) =>
  Number(transactions.reduce((sum, transaction) => sum + transaction.amount, 0).toFixed(2));

const inDateRange = (transaction: Transaction, startDate: string, endDate: string) =>
  (!startDate || transaction.date >= startDate) && (!endDate || transaction.date <= endDate);

const groupDeposits = (transactions: Transaction[], data: AppData): DepositEvent[] => {
  const groups = new Map<string, Transaction[]>();
  for (const transaction of transactions) {
    const key = transaction.depositGroupId || transaction.id;
    groups.set(key, [...(groups.get(key) ?? []), transaction]);
  }

  return Array.from(groups.entries())
    .map(([id, groupTransactions]) => {
      const sorted = [...groupTransactions].sort((a, b) => a.accountId.localeCompare(b.accountId));
      const first = sorted[0];
      const accountNames = sorted.map(
        (transaction) => data.accounts.find((account) => account.id === transaction.accountId)?.name ?? "Unknown"
      );
      return {
        id,
        date: first.date,
        source: sourceName(first),
        total: sumTransactions(sorted),
        notes: first.notes,
        accountNames,
        transactions: sorted
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.total - a.total);
};

export const DepositsScreen = ({ data, mutate }: { data: AppData; mutate: MutateFinanceData }) => {
  const [startDate, setStartDate] = useState(currentMonthStart());
  const [endDate, setEndDate] = useState(todayIso());
  const [draft, setDraft] = useState<DepositDraft>(() => blankDeposit(data));
  const [sourceEntryMode, setSourceEntryMode] = useState<"existing" | "new">("new");
  const [editingDepositId, setEditingDepositId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);

  const incomeTransactions = useMemo(() => data.transactions.filter((transaction) => transaction.type === "income"), [data.transactions]);
  const categoryOptions = useMemo(() => data.categories.filter((category) => !category.archived), [data.categories]);
  const sourceOptions = useMemo(
    () =>
      Array.from(
        new Set(
          incomeTransactions.map((transaction) => transaction.incomeSource?.trim()).filter((source): source is string => Boolean(source))
        )
      ).sort(),
    [incomeTransactions]
  );
  const periodTransactions = useMemo(
    () => incomeTransactions.filter((transaction) => inDateRange(transaction, startDate, endDate)),
    [endDate, incomeTransactions, startDate]
  );

  const sourceTotals = useMemo(() => {
    const history = new Map<string, { total: number; count: number }>();
    for (const transaction of incomeTransactions) {
      const source = sourceName(transaction);
      const current = history.get(source) ?? { total: 0, count: 0 };
      current.total = Number((current.total + transaction.amount).toFixed(2));
      current.count += 1;
      history.set(source, current);
    }

    const period = new Map<string, number>();
    for (const transaction of periodTransactions) {
      const source = sourceName(transaction);
      period.set(source, Number(((period.get(source) ?? 0) + transaction.amount).toFixed(2)));
    }

    return Array.from(history.entries())
      .map(([source, totals]): SourceTotal => ({
        source,
        periodTotal: period.get(source) ?? 0,
        historyTotal: totals.total,
        count: totals.count
      }))
      .sort((a, b) => b.periodTotal - a.periodTotal || b.historyTotal - a.historyTotal);
  }, [incomeTransactions, periodTransactions]);

  const depositEvents = useMemo(() => groupDeposits(periodTransactions, data), [data, periodTransactions]);
  const allocationPreview = useMemo(
    () => calculateSplitAllocations(draft.totalAmount, draft.allocations),
    [draft.allocations, draft.totalAmount]
  );
  const selectedAccountIds = draft.allocations.map((allocation) => allocation.destinationAccountId).filter(Boolean);
  const hasDuplicateAccounts = new Set(selectedAccountIds).size !== selectedAccountIds.length;
  const periodTotal = sumTransactions(periodTransactions);
  const historyTotal = sumTransactions(incomeTransactions);
  const topSource = sourceTotals.find((item) => item.periodTotal > 0) ?? sourceTotals[0];
  const chartRows = sourceTotals.filter((item) => item.periodTotal > 0);
  const chartHeight = Math.max(280, chartRows.length * 56 + 90);

  const resetDraft = (incomeSource = "") => setDraft({ ...blankDeposit(data), incomeSource });

  useEffect(() => {
    if (!modalOpen) return;
    const selectedCategoryStillExists = draft.categoryId ? categoryOptions.some((category) => category.id === draft.categoryId) : true;
    if (!selectedCategoryStillExists || !draft.categoryId) {
      setDraft((current) => ({ ...current, categoryId: defaultDepositCategoryId(data.categories) }));
    }
  }, [categoryOptions, data.categories, draft.categoryId, modalOpen]);

  const openModal = () => {
    const initialSource = sourceOptions[0] ?? "";
    setEditingDepositId(null);
    setSourceEntryMode(initialSource ? "existing" : "new");
    resetDraft(initialSource);
    setModalOpen(true);
  };

  const openEditDeposit = (event: DepositEvent) => {
    const first = event.transactions[0];
    const incomeSource = first.incomeSource?.trim() || (event.source === "Unspecified" ? "" : event.source);
    setEditingDepositId(event.id);
    setSourceEntryMode(sourceOptions.includes(incomeSource) ? "existing" : "new");
    setDraft({
      date: first.date,
      incomeSource,
      totalAmount: event.total,
      categoryId: first.categoryId,
      tags: [...first.tags],
      notes: first.notes,
      taxRelevant: first.taxRelevant,
      reviewed: event.transactions.every((transaction) => transaction.reviewed),
      reconciled: event.transactions.every((transaction) => transaction.reconciled),
      allocations: event.transactions.map((transaction) => ({
        id: newAllocationId(),
        destinationAccountId: transaction.accountId,
        allocationType: "fixed",
        allocationValue: transaction.amount
      }))
    });
    setModalOpen(true);
  };

  const showAllHistory = () => {
    setStartDate("");
    setEndDate("");
  };

  const closeModal = () => {
    setSaveError("");
    setModalOpen(false);
    setEditingDepositId(null);
    resetDraft();
  };

  const switchSourceEntryMode = (mode: "existing" | "new") => {
    setSourceEntryMode(mode);
    setDraft({ ...draft, incomeSource: mode === "existing" ? (sourceOptions[0] ?? "") : "" });
  };

  const addAllocation = () => {
    const used = new Set(draft.allocations.map((allocation) => allocation.destinationAccountId));
    const nextAccountId = data.accounts.find((account) => !account.archived && !used.has(account.id))?.id ?? data.accounts[0]?.id ?? "";
    setDraft({
      ...draft,
      allocations: [
        ...draft.allocations,
        {
          id: newAllocationId(),
          destinationAccountId: nextAccountId,
          allocationType: "percentage",
          allocationValue: 0
        }
      ]
    });
  };

  const updateAllocation = (id: string, patch: Partial<AllocationDraft>) => {
    setDraft({
      ...draft,
      allocations: draft.allocations.map((allocation) => (allocation.id === id ? { ...allocation, ...patch } : allocation))
    });
  };

  const removeAllocation = (id: string) => {
    setDraft({ ...draft, allocations: draft.allocations.filter((allocation) => allocation.id !== id) });
  };

  const duplicateDeposit = async (event: DepositEvent) => {
    await mutate(`/api/deposits/${event.id}/duplicate`, { method: "POST", body: JSON.stringify({}) });
  };

  const saveDeposit = async () => {
    setSaving(true);
    try {
      await mutate(editingDepositId ? `/api/deposits/${editingDepositId}` : "/api/deposits/split", {
        method: editingDepositId ? "PUT" : "POST",
        body: JSON.stringify({
          ...draft,
          totalAmount: Number(draft.totalAmount),
          categoryId: draft.categoryId || undefined,
          allocations: draft.allocations.map((allocation) => ({
            destinationAccountId: allocation.destinationAccountId,
            allocationType: allocation.allocationType,
            allocationValue: Number(allocation.allocationValue)
          }))
        })
      });
      closeModal();
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const saveDisabled =
    !draft.incomeSource.trim() ||
    Number(draft.totalAmount) <= 0 ||
    !allocationPreview.isBalanced ||
    hasDuplicateAccounts ||
    draft.allocations.some((allocation) => !allocation.destinationAccountId || Number(allocation.allocationValue) <= 0);

  return (
    <div className="screen-stack deposits-screen">
      <div className="metric-grid">
        <MetricCard label="Range Income" value={periodTotal} detail={`${periodTransactions.length} income rows`} tone="green" />
        <MetricCard label="All-Time Income" value={historyTotal} detail={`${incomeTransactions.length} income rows`} tone="teal" />
        <MetricCard
          label="Income Sources"
          value={String(sourceTotals.length)}
          detail={topSource ? `${topSource.source}: ${currency(topSource.historyTotal)}` : "No source data"}
          tone="blue"
        />
        <MetricCard
          label="Deposit Events"
          value={String(depositEvents.length)}
          detail={`${startDate || "Start"} to ${endDate || "End"}`}
          tone="amber"
        />
      </div>

      <Panel
        title="Income Sources"
        className="deposits-primary-panel"
        action={
          <div className="deposits-panel-actions">
            <Field label="Start">
              <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
            </Field>
            <Field label="End">
              <input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
            </Field>
            <button className="button" onClick={showAllHistory} type="button">
              All History
            </button>
            <button className="button primary" onClick={openModal} type="button">
              <PlusCircle size={16} />
              Add Deposit
            </button>
          </div>
        }
      >
        <div className="deposits-source-grid">
          <div className="chart-box deposits-source-chart">
            {chartRows.length ? (
              <ResponsiveContainer width="100%" height={chartHeight}>
                <BarChart data={chartRows} layout="vertical" margin={{ top: 8, right: 26, bottom: 8, left: 12 }}>
                  <CartesianGrid stroke="#24303d" />
                  <XAxis type="number" stroke="#8ea3b8" tickFormatter={(value) => currency(Number(value)).replace(".00", "")} />
                  <YAxis type="category" dataKey="source" stroke="#8ea3b8" width={150} />
                  <Tooltip
                    formatter={(value) => currency(Number(value))}
                    contentStyle={{ background: "#0c1118", border: "1px solid #263447" }}
                  />
                  <Bar dataKey="periodTotal" name="Range Income" radius={[0, 4, 4, 0]}>
                    {chartRows.map((row, index) => (
                      <Cell key={row.source} fill={chartColor(index)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState title="No income found" detail="Income transactions in the selected date range will appear here." />
            )}
          </div>

          <div className="deposits-source-side">
            <div className="chart-box deposits-pie-chart">
              {chartRows.length ? (
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie data={chartRows} dataKey="periodTotal" nameKey="source" innerRadius={52} outerRadius={82} paddingAngle={3}>
                      {chartRows.map((row, index) => (
                        <Cell key={row.source} fill={chartColor(index)} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value) => currency(Number(value))}
                      contentStyle={{ background: "#0c1118", border: "1px solid #263447" }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <EmptyState title="No split" detail="Range source share is empty." />
              )}
            </div>
            <div className="table-wrap deposits-source-table-wrap">
              <table className="deposits-source-table">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Range</th>
                    <th>All Time</th>
                  </tr>
                </thead>
                <tbody>
                  {sourceTotals.map((item, index) => (
                    <tr key={item.source}>
                      <td>
                        <span className="source-label">
                          <span className="swatch" style={{ background: chartColor(index) }} />
                          <strong>{item.source}</strong>
                        </span>
                      </td>
                      <td className="numeric">{currency(item.periodTotal)}</td>
                      <td className="numeric">{currency(item.historyTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </Panel>

      <Panel title="Deposit History" action={<StatusPill tone="info">{depositEvents.length} events</StatusPill>}>
        {depositEvents.length ? (
          <div className="table-wrap deposits-history-table-wrap">
            <table data-responsive="true" className="deposits-history-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Source</th>
                  <th>Accounts</th>
                  <th>Notes</th>
                  <th>Amount</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {depositEvents.map((event) => (
                  <tr key={event.id}>
                    <td data-label="Date">{event.date}</td>
                    <td data-label="Source">
                      <strong>{event.source}</strong>
                      {event.transactions.length > 1 && <span className="muted">{event.transactions.length} split rows</span>}
                    </td>
                    <td data-label="Accounts">{event.accountNames.join(", ")}</td>
                    <td data-label="Notes">{event.notes}</td>
                    <td data-label="Amount" className="numeric">
                      {currency(event.total)}
                    </td>
                    <td className="actions-cell deposits-actions-cell">
                      <AsyncButton
                        className="icon-button"
                        onClick={() => duplicateDeposit(event)}
                        title="Duplicate deposit"
                        aria-label={`Duplicate ${event.source} deposit`}
                        type="button"
                      >
                        <Copy size={15} />
                      </AsyncButton>
                      <button className="button small ghost" onClick={() => openEditDeposit(event)} title="Edit deposit" type="button">
                        <Pencil size={15} />
                        Edit Deposit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No deposits found" detail="Income deposits in the selected date range will appear here." />
        )}
      </Panel>

      {modalOpen && (
        <Modal
          size="wide"
          title={editingDepositId ? "Edit deposit" : "New deposit"}
          onClose={() => !saving && closeModal()}
          footer={
            <>
              <button className="button ghost" disabled={saving} onClick={closeModal} type="button">
                Cancel
              </button>
              <button className="button primary" onClick={saveDeposit} disabled={saving || saveDisabled} type="button">
                <Save size={16} />
                Save deposit
              </button>
            </>
          }
        >
          {saveError && <p role="alert">{saveError}</p>}
          <div className="deposit-editor">
            <div>
              <h3>Deposit details</h3>
              <div className="form-grid deposits-modal-form">
                <Field label="Date">
                  <input type="date" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} />
                </Field>
                {sourceOptions.length > 0 && (
                  <div className="segmented deposits-source-mode">
                    <button
                      className={sourceEntryMode === "existing" ? "active" : ""}
                      onClick={() => switchSourceEntryMode("existing")}
                      type="button"
                    >
                      Existing
                    </button>
                    <button
                      className={sourceEntryMode === "new" ? "active" : ""}
                      onClick={() => switchSourceEntryMode("new")}
                      type="button"
                    >
                      New Source
                    </button>
                  </div>
                )}
                <Field label="Income Source">
                  {sourceEntryMode === "existing" && sourceOptions.length > 0 ? (
                    <select value={draft.incomeSource} onChange={(event) => setDraft({ ...draft, incomeSource: event.target.value })}>
                      {sourceOptions.map((source) => (
                        <option value={source} key={source}>
                          {source}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input value={draft.incomeSource} onChange={(event) => setDraft({ ...draft, incomeSource: event.target.value })} />
                  )}
                </Field>
                <Field label="Total Amount">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={draft.totalAmount}
                    onChange={(event) => setDraft({ ...draft, totalAmount: Number(event.target.value) })}
                  />
                </Field>
                <Field label="Category">
                  <select
                    key={categoryOptions.map((category) => category.id).join("|")}
                    value={draft.categoryId ?? ""}
                    onChange={(event) => setDraft({ ...draft, categoryId: event.target.value || undefined })}
                  >
                    <option value="">Uncategorized</option>
                    {categoryOptions.map((category) => (
                      <option value={category.id} key={category.id}>
                        {category.name} ({category.type})
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <details className="more-fields">
                <summary>Notes, tags & tax details</summary>
                <div className="form-grid">
                  <Field label="Tags">
                    <select
                      multiple
                      value={draft.tags}
                      onChange={(event) => setDraft({ ...draft, tags: Array.from(event.target.selectedOptions, (option) => option.value) })}
                    >
                      {data.tags.map((tag) => (
                        <option value={tag.id} key={tag.id}>
                          {tag.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Notes">
                    <textarea rows={3} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
                  </Field>
                  <div className="check-grid deposits-check-grid">
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={draft.taxRelevant}
                        onChange={(event) => setDraft({ ...draft, taxRelevant: event.target.checked })}
                      />
                      Tax relevant
                    </label>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={draft.reviewed}
                        onChange={(event) => setDraft({ ...draft, reviewed: event.target.checked })}
                      />
                      Reviewed
                    </label>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={draft.reconciled}
                        onChange={(event) => setDraft({ ...draft, reconciled: event.target.checked })}
                      />
                      Reconciled
                    </label>
                  </div>
                </div>
              </details>
              <div className="allocation-box deposits-allocation-box">
                <div className="subheader">
                  <h3>Split across accounts</h3>
                  <button className="button small" onClick={addAllocation} type="button">
                    <Plus size={14} />
                    Add account
                  </button>
                </div>
                {draft.allocations.map((allocation, i) => (
                  <div className="deposit-allocation-row" key={allocation.id}>
                    <span className="swatch" style={{ background: splitColor(i) }} />
                    <select
                      aria-label={"Account " + (i + 1)}
                      value={allocation.destinationAccountId}
                      onChange={(e) => updateAllocation(allocation.id, { destinationAccountId: e.target.value })}
                    >
                      {data.accounts.map((account) => (
                        <option value={account.id} key={account.id}>
                          {account.name}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label={"Allocation " + (i + 1)}
                      type="number"
                      step="0.01"
                      min="0"
                      value={allocation.allocationValue || ""}
                      placeholder="0"
                      onChange={(e) => updateAllocation(allocation.id, { allocationValue: Number(e.target.value) })}
                    />
                    <div className="segmented">
                      {(["percentage", "fixed"] as const).map((unit) => (
                        <button
                          type="button"
                          key={unit}
                          aria-pressed={allocation.allocationType === unit}
                          className={allocation.allocationType === unit ? "active" : ""}
                          onClick={() => updateAllocation(allocation.id, { allocationType: unit })}
                        >
                          {unit === "percentage" ? "%" : "$"}
                        </button>
                      ))}
                    </div>
                    <button className="icon-button" onClick={() => removeAllocation(allocation.id)} aria-label="Remove allocation">
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
            <aside className="deposit-preview">
              <Engraving />
              <h3>Deposit preview</h3>
              <div className="display-amount">{currency(draft.totalAmount)}</div>
              <div className="allocation-bar">
                {allocationPreview.lines.map((line, i) => (
                  <div
                    key={i}
                    style={{
                      flex: line.amount,
                      background: splitColor(draft.allocations.findIndex((a) => a.destinationAccountId === line.destinationAccountId))
                    }}
                  />
                ))}
                {allocationPreview.remainder > 0 && <div style={{ flex: allocationPreview.remainder }} />}
              </div>
              {draft.allocations.map((allocation, i) => (
                <div className="summary-row" key={allocation.id}>
                  <span className="swatch" style={{ background: splitColor(i) }} />
                  <span>{data.accounts.find((a) => a.id === allocation.destinationAccountId)?.name ?? "Select account"}</span>
                  <strong>
                    {currency(
                      allocationPreview.lines.find((line) => line.destinationAccountId === allocation.destinationAccountId)?.amount ?? 0
                    )}
                  </strong>
                </div>
              ))}
              <div className="summary-row" aria-live="polite">
                {!saveDisabled && <CheckCircle2 className="accent" size={19} />}
                <span>
                  {hasDuplicateAccounts
                    ? "Duplicate accounts"
                    : allocationPreview.isBalanced
                      ? "Fully allocated"
                      : "Allocated " + currency(allocationPreview.totalAllocated)}
                </span>
                <strong>
                  {currency(Math.abs(allocationPreview.remainder))}
                  {allocationPreview.remainder < 0 ? " over" : " left"}
                </strong>
              </div>
              <small>
                <Info size={16} /> Records income only. No money is moved.
              </small>
            </aside>
          </div>
        </Modal>
      )}
    </div>
  );
};
