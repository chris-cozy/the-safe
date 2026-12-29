import { useMemo, useState } from "react";
import { Copy, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MutateFinanceData } from "../api";
import type { AppData, BudgetAssignment, BudgetPlan } from "../shared/types";
import { budgetForMonth, budgetPerformance, currency, friendlyMonthLabel, monthKey } from "../shared/finance";
import { ConfirmButton, EmptyState, MonthPicker, Panel, StatusPill } from "./Common";
import { AssignBudget, BudgetEditor } from "./BudgetEditor";

type Dialog = { mode: "edit" | "duplicate" | "assign"; plan?: BudgetPlan };

export const BudgetsScreen = ({ data, mutate, initialPeriod }: { data: AppData; mutate: MutateFinanceData; initialPeriod?: string }) => {
  const [period, setPeriod] = useState(initialPeriod ?? monthKey(new Date()));
  const [manage, setManage] = useState(false);
  const [dialog, setDialog] = useState<Dialog>();
  const plans = data.budgetPlans ?? [];
  const assignments = data.budgetAssignments ?? [];
  const { plan, assignment, defaultPlan } = budgetForMonth(data, period);
  const override = assignment?.kind === "override";
  const month = friendlyMonthLabel(period);
  const remove = (item: BudgetAssignment) => mutate(`/api/budget-assignments/${item.kind}/${item.period}`, { method: "DELETE" });
  const props = {
    data,
    mutate,
    period,
    close: () => setDialog(undefined),
    onSaved: (assigned: boolean) => {
      if (assigned) setManage(false);
      else if (dialog?.mode === "duplicate" || !dialog?.plan) setManage(true);
      setDialog(undefined);
    }
  };

  return (
    <>
      <div className="budget-toolbar">
        <div className="tabs">
          <button aria-pressed={!manage} onClick={() => setManage(false)}>
            Monthly view
          </button>
          <button aria-pressed={manage} onClick={() => setManage(true)}>
            Manage budgets
          </button>
        </div>
        <div className="button-row">
          <MonthPicker value={period} onChange={setPeriod} />
          <button className="button primary" onClick={() => setDialog({ mode: "edit" })}>
            <Plus size={17} />
            New budget
          </button>
        </div>
      </div>
      {manage ? (
        <div className="screen-stack">
          <Panel title="Saved budgets">
            {plans.map((item) => {
              const limits = data.budgets.filter((limit) => limit.planId === item.id);
              const assigned = assignments.some((a) => a.planId === item.id);
              return (
                <div className="budget-row" key={item.id}>
                  <div>
                    <strong>{item.name}</strong>
                    <small>
                      {limits.length} spending {limits.length === 1 ? "limit" : "limits"} · {limits.filter((limit) => limit.active).length}{" "}
                      active
                    </small>
                  </div>
                  <div className="button-row">
                    <button className="button small" onClick={() => setDialog({ mode: "assign", plan: item })}>
                      Assign
                    </button>
                    <button className="button small" onClick={() => setDialog({ mode: "edit", plan: item })}>
                      <Pencil size={15} />
                      Edit
                    </button>
                    <button className="button small" onClick={() => setDialog({ mode: "duplicate", plan: item })}>
                      <Copy size={15} />
                      Duplicate
                    </button>
                    {!assigned && (
                      <ConfirmButton
                        label="Delete budget"
                        prompt={`Delete ${item.name} and its spending limits?`}
                        onConfirm={() => mutate("/api/budget-plans/" + encodeURIComponent(item.id), { method: "DELETE" })}
                      >
                        <Trash2 size={16} />
                      </ConfirmButton>
                    )}
                  </div>
                </div>
              );
            })}
            {!plans.length && <EmptyState title="No saved budgets" detail="Create a budget to reuse its limits across months." />}
          </Panel>
          <Panel title="Budget assignments">
            {[...assignments]
              .sort((a, b) => b.period.localeCompare(a.period))
              .map((item) => {
                const from = friendlyMonthLabel(item.period);
                const name = plans.find((p) => p.id === item.planId)?.name;
                const isDefault = item.kind === "default";
                return (
                  <div className="budget-row" key={item.kind + item.period}>
                    <div>
                      <strong>{name}</strong>
                      <small>{isDefault ? "Default from " + from : from + " only"}</small>
                    </div>
                    <div className="button-row">
                      <button
                        className="text-btn"
                        onClick={() => {
                          setPeriod(item.period);
                          setManage(false);
                        }}
                      >
                        View month
                      </button>
                      <ConfirmButton
                        label={isDefault ? "Remove default" : "Remove override"}
                        prompt={
                          isDefault
                            ? `Remove ${name} as the default from ${from}? Months until the next default change will use the previous default, if any. Overrides stay in place.`
                            : `Remove the override for ${from} and use the applicable default, if any?`
                        }
                        onConfirm={() => remove(item)}
                      >
                        <Trash2 size={16} />
                      </ConfirmButton>
                    </div>
                  </div>
                );
              })}
            {!assignments.length && <EmptyState title="No assignments" detail="Assign a saved budget to one month or set a default." />}
          </Panel>
        </div>
      ) : (
        <div className="screen-grid budgets-layout">
          <div className="panel budget-row span-full">
            <div>
              <div className="button-row">
                <h2>{plan?.name ?? "No budget assigned"}</h2>
                {assignment && <StatusPill tone="info">{override ? "Monthly override" : "Default"}</StatusPill>}
              </div>
              <small>
                {override
                  ? `${month} only · ${defaultPlan ? "Default is " + defaultPlan.name : "No default set"}`
                  : assignment
                    ? "Default since " + friendlyMonthLabel(assignment.period)
                    : `Choose a budget for ${month} or set a default for this and future months.`}
              </small>
            </div>
            <div className="button-row">
              {override && (
                <ConfirmButton
                  className="button small"
                  label={defaultPlan ? "Use default" : "Remove override"}
                  prompt={`Remove the override for ${month}? ${defaultPlan ? defaultPlan.name + " will apply." : "No default is set."}`}
                  onConfirm={() => remove(assignment)}
                >
                  <RotateCcw size={15} />
                  {defaultPlan ? "Use default" : "Remove override"}
                </ConfirmButton>
              )}
              {plan && (
                <button className="button small" onClick={() => setDialog({ mode: "edit", plan })}>
                  <Pencil size={15} />
                  Edit budget
                </button>
              )}
              {plans.length > 0 && (
                <button className="button small" onClick={() => setDialog({ mode: "assign" })}>
                  {plan ? "Change budget" : "Assign budget"}
                </button>
              )}
            </div>
          </div>
          {plan && <BudgetResults data={data} period={period} />}
        </div>
      )}
      {dialog &&
        (dialog.mode === "assign" ? (
          <AssignBudget {...props} selected={dialog.plan?.id} />
        ) : (
          <BudgetEditor {...props} plan={dialog.plan} duplicate={dialog.mode === "duplicate"} />
        ))}
    </>
  );
};

function BudgetResults({ data, period }: { data: AppData; period: string }) {
  const performance = useMemo(() => budgetPerformance(data, period), [data, period]);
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

  return (
    <>
      <Panel title="Monthly limits" className="budgets-primary-panel">
        <div className="table-wrap budgets-table-wrap">
          <table data-responsive="true" className="budgets-table">
            <colgroup>
              <col />
              <col className="budget-money-col" />
              <col className="budget-money-col" />
              <col className="budget-money-col" />
              <col className="budget-used-col" />
              <col className="budget-status-col" />
            </colgroup>
            <thead>
              <tr>
                <th>Budget for</th>
                <th className="numeric">Budget</th>
                <th className="numeric">Actual</th>
                <th className="numeric">Remaining</th>
                <th className="numeric">Used</th>
                <th className="budget-status-heading">Status</th>
              </tr>
            </thead>
            <tbody>
              {performanceRows.map((item) => (
                <tr key={item.budget.id}>
                  <td data-label="Budget for">
                    <strong>{item.name}</strong>
                    <span className="muted">{item.scopeLabel}</span>
                    {item.budget.notes && <span className="muted">{item.budget.notes}</span>}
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
                    {item.budget.amount ? item.percentUsed.toFixed(1) + "%" : "—"}
                    <progress
                      aria-label={item.name}
                      max="100"
                      value={item.overBudget ? 100 : item.percentUsed}
                      className={item.overBudget ? "over" : ""}
                    />
                  </td>
                  <td data-label="Status" className="budget-status-cell">
                    {item.overBudget ? <StatusPill tone="bad">over</StatusPill> : <StatusPill tone="good">on track</StatusPill>}
                  </td>
                </tr>
              ))}
              {!performanceRows.length && (
                <tr>
                  <td colSpan={6}>
                    <EmptyState title="No active limits" detail="Edit this budget to enable a category or account limit." />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Budget performance"
        className="budgets-performance-panel"
        action={<StatusPill tone="info">{friendlyMonthLabel(period)}</StatusPill>}
      >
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
            <EmptyState title="No performance data" detail={`There are no active limits for ${period}.`} />
          )}
        </div>
      </Panel>
    </>
  );
}
