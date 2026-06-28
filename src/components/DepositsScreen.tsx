import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Copy, Pencil, Plus, PlusCircle, Save, Trash2 } from "lucide-react";
import type { MutateFinanceData } from "../api";
import type { AllocationType, AppData, Category, Transaction } from "../shared/types";
import { calculateSplitAllocations, currency, monthKey, todayIso } from "../shared/finance";
import { EmptyState, Field, MetricCard, Modal, Panel, StatusPill } from "./Common";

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
const sourceName = (transaction: Transaction) => transaction.incomeSource?.trim() || "Unspecified";
const currentMonthStart = () => `${monthKey(new Date())}-01`;
const timestampValue = (value?: string) => (value ? new Date(value).getTime() || 0 : 0);
const newestCategory = (categories: Category[]) =>
  [...categories].sort((a, b) => timestampValue(b.createdAt || b.updatedAt) - timestampValue(a.createdAt || a.updatedAt) || a.name.localeCompare(b.name))[0];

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
      id: crypto.randomUUID(),
      destinationAccountId: data.accounts.find((account) => !account.archived)?.id ?? data.accounts[0]?.id ?? "",
      allocationType: "percentage",
      allocationValue: 100
    }
  ]
});

const sumTransactions = (transactions: Transaction[]) => Number(transactions.reduce((sum, transaction) => sum + transaction.amount, 0).toFixed(2));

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
      const accountNames = sorted.map((transaction) => data.accounts.find((account) => account.id === transaction.accountId)?.name ?? "Unknown");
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
  const [modalOpen, setModalOpen] = useState(false);

  const incomeTransactions = useMemo(() => data.transactions.filter((transaction) => transaction.type === "income"), [data.transactions]);
  const categoryOptions = useMemo(() => data.categories.filter((category) => !category.archived), [data.categories]);
  const sourceOptions = useMemo(
    () =>
      Array.from(new Set(incomeTransactions.map((transaction) => transaction.incomeSource?.trim()).filter((source): source is string => Boolean(source)))).sort(),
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
  const allocationPreview = useMemo(() => calculateSplitAllocations(draft.totalAmount, draft.allocations), [draft.allocations, draft.totalAmount]);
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
        id: crypto.randomUUID(),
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
    setModalOpen(false);
    setEditingDepositId(null);
    resetDraft();
  };

  const switchSourceEntryMode = (mode: "existing" | "new") => {
    setSourceEntryMode(mode);
    setDraft({ ...draft, incomeSource: mode === "existing" ? sourceOptions[0] ?? "" : "" });
  };

  const addAllocation = () => {
    const used = new Set(draft.allocations.map((allocation) => allocation.destinationAccountId));
    const nextAccountId = data.accounts.find((account) => !account.archived && !used.has(account.id))?.id ?? data.accounts[0]?.id ?? "";
    setDraft({
      ...draft,
      allocations: [
        ...draft.allocations,
        {
          id: crypto.randomUUID(),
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
        <MetricCard label="Income Sources" value={String(sourceTotals.length)} detail={topSource ? `${topSource.source}: ${currency(topSource.historyTotal)}` : "No source data"} tone="blue" />
        <MetricCard label="Deposit Events" value={String(depositEvents.length)} detail={`${startDate || "Start"} to ${endDate || "End"}`} tone="amber" />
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
                  <Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ background: "#0c1118", border: "1px solid #263447" }} />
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
                    <Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ background: "#0c1118", border: "1px solid #263447" }} />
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
            <table className="deposits-history-table">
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
                    <td>{event.date}</td>
                    <td>
                      <strong>{event.source}</strong>
                      {event.transactions.length > 1 && <span className="muted">{event.transactions.length} split rows</span>}
                    </td>
                    <td>{event.accountNames.join(", ")}</td>
                    <td>{event.notes}</td>
                    <td className="numeric">{currency(event.total)}</td>
                    <td className="actions-cell deposits-actions-cell">
                      <button className="icon-button" onClick={() => duplicateDeposit(event)} title="Duplicate deposit" aria-label={`Duplicate ${event.source} deposit`} type="button">
                        <Copy size={15} />
                      </button>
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
          title={editingDepositId ? "Edit Deposit" : "Add Deposit"}
          onClose={closeModal}
          footer={
            <>
              <button className="button ghost" onClick={closeModal} type="button">
                Cancel
              </button>
              <button className="button primary" onClick={saveDeposit} disabled={saveDisabled} type="button">
                <Save size={16} />
                {editingDepositId ? "Save Deposit" : "Add Deposit"}
              </button>
            </>
          }
        >
          <div className="form-grid deposits-modal-form">
            <Field label="Date">
              <input type="date" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} />
            </Field>
            {sourceOptions.length > 0 && (
              <div className="segmented deposits-source-mode">
                <button className={sourceEntryMode === "existing" ? "active" : ""} onClick={() => switchSourceEntryMode("existing")} type="button">
                  Existing
                </button>
                <button className={sourceEntryMode === "new" ? "active" : ""} onClick={() => switchSourceEntryMode("new")} type="button">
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
              <input type="number" step="0.01" min="0" value={draft.totalAmount} onChange={(event) => setDraft({ ...draft, totalAmount: Number(event.target.value) })} />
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
            <Field label="Tags">
              <select multiple value={draft.tags} onChange={(event) => setDraft({ ...draft, tags: Array.from(event.target.selectedOptions, (option) => option.value) })}>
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
                <input type="checkbox" checked={draft.taxRelevant} onChange={(event) => setDraft({ ...draft, taxRelevant: event.target.checked })} />
                Tax relevant
              </label>
              <label className="check-row">
                <input type="checkbox" checked={draft.reviewed} onChange={(event) => setDraft({ ...draft, reviewed: event.target.checked })} />
                Reviewed
              </label>
              <label className="check-row">
                <input type="checkbox" checked={draft.reconciled} onChange={(event) => setDraft({ ...draft, reconciled: event.target.checked })} />
                Reconciled
              </label>
            </div>

            <div className="allocation-box deposits-allocation-box">
              <div className="subheader">
                <strong>Allocations</strong>
                <button className="button small" onClick={addAllocation} type="button">
                  <Plus size={14} />
                  Add
                </button>
              </div>
              {draft.allocations.map((allocation) => {
                const previewLine = allocationPreview.lines.find((line) => line.destinationAccountId === allocation.destinationAccountId);
                return (
                  <div className="deposit-allocation-row" key={allocation.id}>
                    <select value={allocation.destinationAccountId} onChange={(event) => updateAllocation(allocation.id, { destinationAccountId: event.target.value })}>
                      {data.accounts.map((account) => (
                        <option value={account.id} key={account.id}>
                          {account.name}
                        </option>
                      ))}
                    </select>
                    <select value={allocation.allocationType} onChange={(event) => updateAllocation(allocation.id, { allocationType: event.target.value as AllocationType })}>
                      <option value="percentage">%</option>
                      <option value="fixed">$</option>
                    </select>
                    <input type="number" step="0.01" value={allocation.allocationValue} onChange={(event) => updateAllocation(allocation.id, { allocationValue: Number(event.target.value) })} />
                    <output>{currency(previewLine?.amount ?? 0)}</output>
                    <button className="icon-button danger" onClick={() => removeAllocation(allocation.id)} title="Remove allocation" type="button">
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
              <div className="deposit-allocation-summary">
                <span>Allocated {currency(allocationPreview.totalAllocated)}</span>
                <StatusPill tone={allocationPreview.isBalanced && !hasDuplicateAccounts ? "good" : "warn"}>
                  {hasDuplicateAccounts ? "duplicate accounts" : allocationPreview.isBalanced ? "balanced" : `${currency(allocationPreview.remainder)} remaining`}
                </StatusPill>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
