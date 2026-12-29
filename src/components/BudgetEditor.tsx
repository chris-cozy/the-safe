import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { MutateFinanceData } from "../api";
import type { AppData, Budget, BudgetAssignment, BudgetPlan } from "../shared/types";
import { budgetForMonth, friendlyMonthLabel } from "../shared/finance";
import { AsyncButton, Field, Modal } from "./Common";

type Props = { data: AppData; mutate: MutateFinanceData; period: string; close: () => void; onSaved: (assigned: boolean) => void };
type Use = BudgetAssignment["kind"] | "";
type Limit = Pick<Budget, "scope" | "notes" | "active"> & { id?: string; target: string; amount: string };

function BudgetUse({
  data,
  period,
  value,
  change,
  optional
}: {
  data: AppData;
  period: string;
  value: Use;
  change: (value: Use) => void;
  optional?: boolean;
}) {
  const { assignment } = budgetForMonth(data, period);
  const month = friendlyMonthLabel(period);
  return (
    <Field label="Apply budget">
      <select aria-label="Apply budget" value={value} onChange={(event) => change(event.target.value as Use)}>
        {optional && <option value="">Save without assigning</option>}
        <option value="default">Default from {month}</option>
        <option value="override">{month} only</option>
      </select>
      {value === "default" && (
        <small>
          Applies until the next default change.{" "}
          {assignment?.kind === "override" ? `The override for ${month} will stay in place.` : "Monthly overrides stay in place."}
        </small>
      )}
      {value === "override" && <small>Only this month changes. The default stays the same.</small>}
    </Field>
  );
}

export function AssignBudget({ data, mutate, period, close, onSaved, selected }: Props & { selected?: string }) {
  const { assignment } = budgetForMonth(data, period);
  const [planId, setPlanId] = useState(selected ?? assignment?.planId ?? data.budgetPlans?.[0]?.id);
  const [kind, setKind] = useState<Use>(assignment ? "override" : "default");
  const save = async () => {
    await mutate("/api/budget-assignments", { method: "PUT", body: JSON.stringify({ planId, kind, period }) });
    onSaved(true);
  };
  return (
    <Modal
      title="Assign budget"
      onClose={close}
      footer={
        <>
          <button className="button ghost" onClick={close}>
            Cancel
          </button>
          <AsyncButton className="button primary" disabled={!planId} onClick={save}>
            Apply budget
          </AsyncButton>
        </>
      }
    >
      <div className="screen-stack">
        <Field label="Budget">
          <select value={planId} onChange={(event) => setPlanId(event.target.value)}>
            {data.budgetPlans?.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name}
              </option>
            ))}
          </select>
        </Field>
        <BudgetUse data={data} period={period} value={kind} change={setKind} />
      </div>
    </Modal>
  );
}

export function BudgetEditor({
  data,
  mutate,
  period,
  close,
  onSaved,
  plan,
  duplicate
}: Props & { plan?: BudgetPlan; duplicate?: boolean }) {
  const editing = plan && !duplicate;
  const [name, setName] = useState(duplicate ? `${plan?.name} copy` : (plan?.name ?? ""));
  const [use, setUse] = useState<Use>(!data.budgetPlans?.length ? "default" : "");
  const eligibleCategory = (item: AppData["categories"][number]) => !item.archived && ["expense", "tax", "general"].includes(item.type);
  const hasCategories = data.categories.some(eligibleCategory);
  const blank = (): Limit => ({
    scope: hasCategories ? "category" : "account",
    target: "",
    amount: "",
    notes: "",
    active: true
  });
  const [limits, setLimits] = useState<Limit[]>(() => {
    const existing = plan ? data.budgets.filter((limit) => limit.planId === plan.id) : [];
    return existing.length
      ? existing.map((limit) => ({
          id: editing ? limit.id : undefined,
          scope: limit.scope,
          target: (limit.accountId ?? limit.categoryId) || "",
          amount: String(limit.amount),
          notes: limit.notes,
          active: limit.active
        }))
      : [blank()];
  });
  const update = (index: number, change: Partial<Limit>) =>
    setLimits((items) => items.map((item, i) => (i === index ? { ...item, ...change } : item)));
  const valid =
    name.trim() &&
    limits.length &&
    limits.every((limit) => limit.target && limit.amount && Number(limit.amount) >= 0 && /^\d*(\.\d{0,2})?$/.test(limit.amount));
  const save = async () => {
    const body = JSON.stringify({
      name,
      assignment: use ? { period, kind: use } : undefined,
      limits: limits.map(({ target, amount, ...limit }) => ({
        ...limit,
        amount: Number(amount),
        [limit.scope === "account" ? "accountId" : "categoryId"]: target
      }))
    });
    await mutate(editing ? "/api/budget-plans/" + encodeURIComponent(plan.id) : "/api/budget-plans", {
      method: editing ? "PUT" : "POST",
      body
    });
    onSaved(Boolean(use));
  };
  return (
    <Modal
      size="wide"
      title={editing ? "Edit budget" : duplicate ? "Duplicate budget" : "New budget"}
      onClose={close}
      footer={
        <>
          <button className="button ghost" onClick={close}>
            Cancel
          </button>
          <AsyncButton className="button primary" disabled={!valid} onClick={save}>
            {editing ? "Save changes" : "Create budget"}
          </AsyncButton>
        </>
      }
    >
      <div className="screen-stack budget-editor">
        <div className="form-grid">
          <Field label="Budget name">
            <input autoFocus placeholder="e.g. Standard" value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          {editing ? (
            <p className="muted">
              Changes apply to every month using this budget, including past months. Duplicate it to make a separate version.
            </p>
          ) : (
            <BudgetUse data={data} period={period} value={use} change={setUse} optional />
          )}
        </div>
        <div>
          <h3>Spending limits</h3>
          {limits.map((limit, index) => {
            const account = limit.scope === "account";
            const options = account
              ? data.accounts.filter((item) => item.id === limit.target || !item.archived)
              : data.categories.filter((item) => item.id === limit.target || eligibleCategory(item));
            return (
              <div key={index} className="budget-limit" role="group" aria-label={`Limit ${index + 1}`}>
                <Field label="Scope">
                  <select value={limit.scope} onChange={(e) => update(index, { scope: e.target.value as Budget["scope"], target: "" })}>
                    <option value="category">Category</option>
                    <option value="account">Account</option>
                  </select>
                </Field>
                <Field label={account ? "Account" : "Category"}>
                  <select value={limit.target} onChange={(e) => update(index, { target: e.target.value })}>
                    <option value="">Choose {account ? "account" : "category"}</option>
                    {options.map((item) => (
                      <option
                        key={item.id}
                        value={item.id}
                        disabled={limits.some((l, i) => i !== index && l.scope === limit.scope && l.target === item.id)}
                      >
                        {item.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Limit ($)">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={limit.amount}
                    onChange={(e) => update(index, { amount: e.target.value })}
                  />
                </Field>
                <Field label="Notes">
                  <input placeholder="Optional" value={limit.notes} onChange={(e) => update(index, { notes: e.target.value })} />
                </Field>
                <label className="check-row">
                  <input type="checkbox" checked={limit.active} onChange={(e) => update(index, { active: e.target.checked })} />
                  Active
                </label>
                <button
                  className="icon-button danger"
                  aria-label={`Remove limit ${index + 1}`}
                  onClick={() => setLimits(limits.filter((_, i) => i !== index))}
                >
                  <Trash2 size={17} />
                </button>
              </div>
            );
          })}
          <button className="button small" onClick={() => setLimits([...limits, blank()])}>
            <Plus size={16} />
            Add limit
          </button>
          {!hasCategories && !data.accounts.some((item) => !item.archived) && (
            <p className="muted">Create a category or account first to set a spending limit.</p>
          )}
        </div>
      </div>
    </Modal>
  );
}
