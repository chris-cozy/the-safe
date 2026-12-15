import { useMemo, useState } from "react";
import { Pencil, Plus, Save, Trash2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MutateFinanceData } from "../api";
import type { AppData, Budget } from "../shared/types";
import { budgetPerformance, currency, monthKey } from "../shared/finance";
import { AsyncButton, ConfirmButton, EmptyState, Field, Modal, Panel, StatusPill } from "./Common";

type BudgetDraft = Pick<Budget, "id" | "scope" | "categoryId" | "accountId" | "period" | "amount" | "notes" | "active">;

const defaultBudgetCategoryId = (data: AppData) =>
  data.categories.find((category) => !category.archived && category.type === "expense")?.id ?? "";

const defaultBudgetAccountId = (data: AppData) => data.accounts.find((account) => !account.archived)?.id ?? "";

const blankBudget = (period: string, categoryId = "", accountId = ""): BudgetDraft => ({
  id: "",
  scope: "category",
  categoryId,
  accountId,
  period,
  amount: 0,
  notes: "",
  active: true
});

export const BudgetsScreen = ({ data, mutate, initialPeriod }: { data: AppData; mutate: MutateFinanceData; initialPeriod?: string }) => {
  const [period, setPeriod] = useState(initialPeriod ?? monthKey(new Date()));
  const [draft, setDraft] = useState<BudgetDraft>(blankBudget(period, defaultBudgetCategoryId(data), defaultBudgetAccountId(data)));
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const performance = useMemo(() => budgetPerformance(data, period), [data, period]);
  const editing = Boolean(draft.id);
  const categoryOptions = useMemo(
    () =>
      data.categories.filter(
        (category) => !category.archived && (category.type === "expense" || category.type === "general" || category.type === "tax")
      ),
    [data.categories]
  );
  const accountOptions = useMemo(() => data.accounts.filter((account) => !account.archived), [data.accounts]);
  const performanceRows = useMemo(
    () =>
      performance.map((item) => ({
        ...item,
        name: item.budget.scope === "account" ? (item.account?.name ?? "Unknown account") : (item.category?.name ?? "Unknown category"),
        scopeLabel: item.budget.scope === "account" ? "Account" : "Category",
        budgetAmount: item.budget.amount,
        actualAmount: item.actual
      })),
    [performance]
  );
  const performanceChartHeight = Math.max(300, performanceRows.length * 44 + 92);
  const targetSelected = draft.scope === "account" ? Boolean(draft.accountId) : Boolean(draft.categoryId);

  const saveBudget = async () => {
    const body = JSON.stringify({
      ...draft,
      categoryId: draft.scope === "category" ? draft.categoryId : undefined,
      accountId: draft.scope === "account" ? draft.accountId : undefined,
      amount: Number(draft.amount)
    });
    if (editing) {
      await mutate(`/api/budgets/${draft.id}`, { method: "PUT", body });
    } else {
      await mutate("/api/budgets", { method: "POST", body });
    }
    setPeriod(draft.period);
    setDraft(blankBudget(draft.period, defaultBudgetCategoryId(data), defaultBudgetAccountId(data)));
    setBudgetModalOpen(false);
  };

  const openAddBudget = () => {
    setDraft(blankBudget(period, defaultBudgetCategoryId(data), defaultBudgetAccountId(data)));
    setBudgetModalOpen(true);
  };

  const editBudget = (budget: Budget) => {
    setPeriod(budget.period);
    setDraft({
      id: budget.id,
      scope: budget.scope,
      categoryId: budget.categoryId,
      accountId: budget.accountId,
      period: budget.period,
      amount: budget.amount,
      notes: budget.notes,
      active: budget.active
    });
    setBudgetModalOpen(true);
  };

  const closeBudgetModal = () => {
    setBudgetModalOpen(false);
    setDraft(blankBudget(period, defaultBudgetCategoryId(data), defaultBudgetAccountId(data)));
  };

  return (
    <div className="screen-grid budgets-layout">
      <Panel
        title="Monthly limits"
        className="budgets-primary-panel"
        action={
          <div className="budgets-panel-actions">
            <Field label="Period">
              <input type="month" value={period} onChange={(event) => setPeriod(event.target.value)} />
            </Field>
            <button className="button primary" onClick={openAddBudget}>
              <Plus size={16} />
              Add Budget
            </button>
          </div>
        }
      >
        <div className="table-wrap budgets-table-wrap">
          <table data-responsive="true" className="budgets-table">
            <colgroup>
              <col />
              <col className="budget-money-col" />
              <col className="budget-money-col" />
              <col className="budget-money-col" />
              <col className="budget-used-col" />
              <col className="budget-status-col" />
              <col className="budget-actions-col" />
            </colgroup>
            <thead>
              <tr>
                <th>Budget For</th>
                <th className="numeric">Budget</th>
                <th className="numeric">Actual</th>
                <th className="numeric">Remaining</th>
                <th className="numeric">Used</th>
                <th className="budget-status-heading">Status</th>
                <th className="budget-actions-heading">Actions</th>
              </tr>
            </thead>
            <tbody>
              {performanceRows.map((item) => (
                <tr key={item.budget.id}>
                  <td data-label="Budget for">
                    <strong>{item.name}</strong>
                    <span className="muted">{item.scopeLabel}</span>
                    <span className="muted">{item.budget.notes || "No notes"}</span>
                  </td>
                  <td data-label="Budget" className="numeric">
                    {currency(item.budget.amount)}
                  </td>
                  <td data-label="Actual" className="numeric">
                    {currency(item.actual)}
                  </td>
                  <td data-label="Remaining" className="numeric">
                    {currency(item.remaining)}
                  </td>
                  <td data-label="Used" className="numeric">
                    {item.percentUsed.toFixed(1)}%
                    <progress aria-label={item.name} max="100" value={item.percentUsed} className={item.overBudget ? "over" : ""} />
                  </td>
                  <td data-label="Status" className="budget-status-cell">
                    {item.overBudget ? <StatusPill tone="bad">over</StatusPill> : <StatusPill tone="good">on track</StatusPill>}
                  </td>
                  <td className="actions-cell budget-table-actions">
                    <button className="button small" onClick={() => editBudget(item.budget)}>
                      <Pencil size={15} />
                      Edit Budget
                    </button>
                    <ConfirmButton
                      label="Delete budget"
                      prompt={"Delete the " + item.name + " budget for " + period + "?"}
                      onConfirm={() => mutate("/api/budgets/" + item.budget.id, { method: "DELETE" })}
                    >
                      <Trash2 size={15} />
                    </ConfirmButton>
                  </td>
                </tr>
              ))}
              {!performanceRows.length && (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      title="No budgets for this period"
                      detail="Add a category or account budget to start tracking performance."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Budget Performance" className="budgets-performance-panel" action={<StatusPill tone="info">{period}</StatusPill>}>
        <div className="chart-box budget-performance-chart">
          {performanceRows.length ? (
            <ResponsiveContainer width="100%" height={performanceChartHeight}>
              <BarChart data={performanceRows} layout="vertical" margin={{ top: 12, right: 18, bottom: 12, left: 8 }} barCategoryGap={18}>
                <CartesianGrid stroke="#1d2938" strokeDasharray="3 3" horizontal={false} />
                <XAxis
                  type="number"
                  stroke="#8ea3b8"
                  tickFormatter={(value) => currency(Number(value))}
                  tickLine={false}
                  axisLine={{ stroke: "#263447" }}
                />
                <YAxis type="category" dataKey="name" width={118} stroke="#a8bac9" tickLine={false} axisLine={false} />
                <Tooltip
                  formatter={(value, name) => [currency(Number(value)), String(name)]}
                  cursor={{ fill: "rgba(34, 211, 238, 0.08)" }}
                  contentStyle={{ background: "#0c1118", border: "1px solid #263447", borderRadius: 8, color: "#d7e1ea" }}
                  labelStyle={{ color: "#f8fafc" }}
                />
                <Legend verticalAlign="top" align="right" iconType="square" wrapperStyle={{ color: "#cbd5e1", paddingBottom: 8 }} />
                <Bar dataKey="budgetAmount" name="Budget" fill="#475569" radius={[0, 4, 4, 0]} barSize={14} />
                <Bar dataKey="actualAmount" name="Actual" fill="#22d3ee" radius={[0, 4, 4, 0]} barSize={14}>
                  {performanceRows.map((row) => (
                    <Cell key={row.budget.id} fill={row.overBudget ? "#fb7185" : "#22d3ee"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState title="No performance data" detail={`There are no active budgets for ${period}.`} />
          )}
        </div>
      </Panel>

      {budgetModalOpen && (
        <Modal
          title={editing ? "Edit Budget" : "Add Budget"}
          onClose={closeBudgetModal}
          footer={
            <>
              <button className="button ghost" onClick={closeBudgetModal}>
                Cancel
              </button>
              <AsyncButton className="button primary" onClick={saveBudget} disabled={!targetSelected || !draft.amount}>
                <Save size={16} />
                {editing ? "Save Budget" : "Create Budget"}
              </AsyncButton>
            </>
          }
        >
          <div className="form-grid budget-modal-form">
            <Field label="Period">
              <input
                type="month"
                value={draft.period}
                onChange={(event) => setDraft((current) => ({ ...current, period: event.target.value }))}
              />
            </Field>
            <Field label="Budget Type">
              <select
                value={draft.scope}
                onChange={(event) => {
                  const scope = event.target.value as Budget["scope"];
                  setDraft({
                    ...draft,
                    scope,
                    categoryId: scope === "category" ? draft.categoryId || defaultBudgetCategoryId(data) : undefined,
                    accountId: scope === "account" ? draft.accountId || defaultBudgetAccountId(data) : undefined
                  });
                }}
              >
                <option value="category">Category</option>
                <option value="account">Account</option>
              </select>
            </Field>
            {draft.scope === "category" ? (
              <Field label="Category">
                <select value={draft.categoryId ?? ""} onChange={(event) => setDraft({ ...draft, categoryId: event.target.value })}>
                  {categoryOptions.map((category) => (
                    <option value={category.id} key={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <Field label="Account">
                <select value={draft.accountId ?? ""} onChange={(event) => setDraft({ ...draft, accountId: event.target.value })}>
                  {accountOptions.map((account) => (
                    <option value={account.id} key={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Budget Amount">
              <input
                type="number"
                min="0"
                step="0.01"
                value={draft.amount}
                onChange={(event) => setDraft({ ...draft, amount: Number(event.target.value) })}
              />
            </Field>
            <Field label="Notes">
              <textarea rows={4} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
            </Field>
            <label className="check-row budget-active-row">
              <input type="checkbox" checked={draft.active} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} />
              Active
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
};
