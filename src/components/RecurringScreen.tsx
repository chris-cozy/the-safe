import { useMemo, useState, type CSSProperties } from "react";
import { Pencil, Plus, PlusCircle, Save, Trash2 } from "lucide-react";
import type { MutateFinanceData } from "../api";
import type { AllocationRule, AppData, Frequency, RecurringRule, TransactionType } from "../shared/types";
import { currency, recurringPreview, todayIso } from "../shared/finance";
import { EmptyState, Field, Modal, Panel, StatusPill } from "./Common";

const frequencies: Frequency[] = ["weekly", "bi-weekly", "semi-monthly", "monthly", "quarterly", "yearly", "custom"];
const recurringTypes: TransactionType[] = ["income", "expense", "transfer", "refund", "adjustment", "investment_contribution"];

type RecurringDraft = Omit<RecurringRule, "createdAt" | "updatedAt" | "endDate" | "accountId" | "categoryId" | "customIntervalDays"> & {
  customIntervalDays: number;
  endDate: string;
  accountId?: string;
  categoryId?: string;
};

const blankRule = (accountId?: string, categoryId?: string): RecurringDraft => ({
  id: "",
  name: "",
  transactionType: "expense" as TransactionType,
  amount: 0,
  frequency: "monthly" as Frequency,
  customIntervalDays: 30,
  startDate: todayIso(),
  endDate: "",
  accountId: accountId || undefined,
  allocationRules: [] as AllocationRule[],
  categoryId: categoryId || undefined,
  tags: [] as string[],
  notes: "",
  active: true
});

const recurringIsDeposit = (transactionType: TransactionType) => transactionType === "income" || transactionType === "refund";

const signedCurrency = (amount: number, isDeposit: boolean) => `${isDeposit ? "+" : "-"}${currency(Math.abs(amount))}`;

const monthLabel = (month: string) =>
  new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric"
  });

const dateLabel = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric"
  });

export const RecurringScreen = ({ data, mutate }: { data: AppData; mutate: MutateFinanceData }) => {
  const [draft, setDraft] = useState<RecurringDraft>(() => blankRule(data.accounts[0]?.id, data.categories[0]?.id));
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const preview = useMemo(() => recurringPreview(data.recurringRules, 120), [data.recurringRules]);
  const previewByMonth = useMemo(() => {
    const groups = new Map<string, typeof preview>();
    for (const item of preview) {
      const month = item.date.slice(0, 7);
      groups.set(month, [...(groups.get(month) ?? []), item]);
    }
    return Array.from(groups, ([month, items]) => ({ month, items }));
  }, [preview]);
  const accountById = useMemo(() => new Map(data.accounts.map((account) => [account.id, account] as const)), [data.accounts]);
  const categoryById = useMemo(() => new Map(data.categories.map((category) => [category.id, category] as const)), [data.categories]);
  const editing = Boolean(draft.id);

  const resetDraft = () => setDraft(blankRule(data.accounts[0]?.id, data.categories[0]?.id));

  const openAddEvent = () => {
    setDraft(blankRule(data.accounts[0]?.id, data.categories[0]?.id));
    setRuleModalOpen(true);
  };

  const openEditRule = (rule: RecurringRule) => {
    setDraft({
      ...rule,
      accountId: rule.accountId || undefined,
      categoryId: rule.categoryId || undefined,
      endDate: rule.endDate ?? "",
      customIntervalDays: rule.customIntervalDays ?? 30
    });
    setRuleModalOpen(true);
  };

  const closeRuleModal = () => {
    setRuleModalOpen(false);
    resetDraft();
  };

  const saveRule = async () => {
    const body = JSON.stringify({
      ...draft,
      amount: Number(draft.amount),
      customIntervalDays: Number(draft.customIntervalDays),
      endDate: draft.endDate || undefined,
      allocationRules: draft.allocationRules.filter((allocation) => allocation.destinationAccountId && allocation.allocationValue > 0)
    });
    if (editing) {
      await mutate(`/api/recurring-rules/${draft.id}`, { method: "PUT", body });
    } else {
      await mutate("/api/recurring-rules", { method: "POST", body });
    }
    closeRuleModal();
  };

  const addAllocation = () => {
    setDraft((current) => ({
      ...current,
      allocationRules: [
        ...current.allocationRules,
        { id: `local-${crypto.randomUUID()}`, destinationAccountId: data.accounts[0]?.id ?? "", allocationType: "percentage", allocationValue: 0 }
      ]
    }));
  };

  const updateAllocation = (index: number, patch: Partial<AllocationRule>) => {
    setDraft((current) => ({
      ...current,
      allocationRules: current.allocationRules.map((allocation, allocationIndex) => (allocationIndex === index ? { ...allocation, ...patch } : allocation))
    }));
  };

  const removeAllocation = (index: number) => {
    setDraft((current) => ({ ...current, allocationRules: current.allocationRules.filter((_, allocationIndex) => allocationIndex !== index) }));
  };

  return (
    <div className="screen-stack recurring-screen">
      <Panel
        title="Recurring Events"
        className="recurring-primary-panel"
        action={
          <button className="button primary" onClick={openAddEvent} type="button">
            <PlusCircle size={16} />
            Add Event
          </button>
        }
      >
        {data.recurringRules.length ? (
          <div className="table-wrap recurring-events-table-wrap">
            <table className="recurring-events-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Frequency</th>
                  <th>Amount</th>
                  <th>Allocations</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.recurringRules.map((rule: RecurringRule) => (
                  <tr key={rule.id}>
                    <td>
                      <strong>{rule.name}</strong>
                      <span className="muted">
                        {rule.startDate}
                        {rule.endDate ? ` to ${rule.endDate}` : ""}
                      </span>
                    </td>
                    <td>{rule.transactionType.replace("_", " ")}</td>
                    <td>{rule.frequency}</td>
                    <td className="numeric">{currency(rule.amount)}</td>
                    <td>{rule.allocationRules.length ? `${rule.allocationRules.length} split lines` : data.accounts.find((account) => account.id === rule.accountId)?.name ?? "Unassigned"}</td>
                    <td>{rule.active ? <StatusPill tone="good">active</StatusPill> : <StatusPill>inactive</StatusPill>}</td>
                    <td className="actions-cell recurring-actions-cell">
                      <button className="button small ghost" onClick={() => openEditRule(rule)} title="Edit rule" type="button">
                        <Pencil size={15} />
                        Edit Rule
                      </button>
                      <button className="icon-button danger" onClick={() => mutate(`/api/recurring-rules/${rule.id}`, { method: "DELETE" })} title="Disable event" aria-label={`Disable ${rule.name}`} type="button">
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No recurring events" detail="Add a recurring event to project scheduled deposits and withdrawals." />
        )}
      </Panel>

      <Panel title="Upcoming Preview">
        {previewByMonth.length ? (
          <div className="recurring-preview-stack">
            {previewByMonth.map((group) => (
              <section className="recurring-preview-month" key={group.month}>
                <div className="recurring-preview-month-header">
                  <h3>{monthLabel(group.month)}</h3>
                  <span>{group.items.length} events</span>
                </div>
                <div className="list-stack">
                  {group.items.map((item) => {
                    const account = accountById.get(item.destinationAccountId || item.accountId || "");
                    const category = item.categoryId ? categoryById.get(item.categoryId) : undefined;
                    const categoryName = category?.name ?? "Uncategorized";
                    const categoryStyle = { "--category-color": category?.color ?? "#94a3b8" } as CSSProperties;
                    const isDeposit = recurringIsDeposit(item.transactionType);

                    return (
                      <div
                        className={`ledger-row recurring-row recurring-preview-row ${isDeposit ? "recurring-deposit" : "recurring-withdrawal"}`}
                        key={`${item.ruleId}-${item.date}-${item.destinationAccountId || item.accountId}-${item.amount}`}
                        style={categoryStyle}
                      >
                        <div className="recurring-preview-entry">
                          <div className="ledger-title-row">
                            <strong>{item.ruleName}</strong>
                            <span className="recurring-kind">{isDeposit ? "Deposit" : "Withdrawal"}</span>
                            <span className="category-pill">{categoryName}</span>
                          </div>
                          <span>
                            {dateLabel(item.date)} - {account?.name ?? "Unassigned"}
                          </span>
                        </div>
                        <strong className="recurring-amount">{signedCurrency(item.amount, isDeposit)}</strong>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <EmptyState title="No upcoming events" detail="Active recurring events within the preview window will appear here." />
        )}
      </Panel>

      {ruleModalOpen && (
        <Modal
          title={editing ? "Edit Recurring Event" : "Add Recurring Event"}
          onClose={closeRuleModal}
          footer={
            <>
              <button className="button ghost" onClick={closeRuleModal} type="button">
                Cancel
              </button>
              <button className="button primary" onClick={saveRule} disabled={!draft.name.trim() || !draft.amount} type="button">
                <Save size={16} />
                {editing ? "Save Event" : "Create Event"}
              </button>
            </>
          }
        >
          <div className="form-grid recurring-modal-form">
            <Field label="Name">
              <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Bi-weekly paycheck" />
            </Field>
            <Field label="Type">
              <select value={draft.transactionType} onChange={(event) => setDraft({ ...draft, transactionType: event.target.value as TransactionType })}>
                {recurringTypes.map((type) => (
                  <option value={type} key={type}>
                    {type.replace("_", " ")}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Amount">
              <input type="number" step="0.01" value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: Number(event.target.value) })} />
            </Field>
            <Field label="Frequency">
              <select value={draft.frequency} onChange={(event) => setDraft({ ...draft, frequency: event.target.value as Frequency })}>
                {frequencies.map((frequency) => (
                  <option value={frequency} key={frequency}>
                    {frequency}
                  </option>
                ))}
              </select>
            </Field>
            {draft.frequency === "custom" && (
              <Field label="Custom Days">
                <input type="number" min={1} value={draft.customIntervalDays} onChange={(event) => setDraft({ ...draft, customIntervalDays: Number(event.target.value) })} />
              </Field>
            )}
            <Field label="Start Date">
              <input type="date" value={draft.startDate} onChange={(event) => setDraft({ ...draft, startDate: event.target.value })} />
            </Field>
            <Field label="End Date">
              <input type="date" value={draft.endDate} onChange={(event) => setDraft({ ...draft, endDate: event.target.value })} />
            </Field>
            <Field label="Primary Account">
              <select value={draft.accountId ?? ""} onChange={(event) => setDraft({ ...draft, accountId: event.target.value || undefined })}>
                <option value="">None</option>
                {data.accounts.map((account) => (
                  <option value={account.id} key={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Category">
              <select value={draft.categoryId ?? ""} onChange={(event) => setDraft({ ...draft, categoryId: event.target.value || undefined })}>
                <option value="">Uncategorized</option>
                {data.categories.map((category) => (
                  <option value={category.id} key={category.id}>
                    {category.name}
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
            <label className="check-row recurring-active-row">
              <input type="checkbox" checked={draft.active} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} />
              Active
            </label>

            <div className="allocation-box">
              <div className="subheader">
                <strong>Allocations</strong>
                <button className="button small" onClick={addAllocation} type="button">
                  <Plus size={14} />
                  Add
                </button>
              </div>
              {draft.allocationRules.map((allocation, index) => (
                <div className="allocation-row" key={allocation.id}>
                  <select value={allocation.destinationAccountId} onChange={(event) => updateAllocation(index, { destinationAccountId: event.target.value })}>
                    {data.accounts.map((account) => (
                      <option value={account.id} key={account.id}>
                        {account.name}
                      </option>
                    ))}
                  </select>
                  <select value={allocation.allocationType} onChange={(event) => updateAllocation(index, { allocationType: event.target.value as AllocationRule["allocationType"] })}>
                    <option value="percentage">%</option>
                    <option value="fixed">$</option>
                  </select>
                  <input type="number" step="0.01" value={allocation.allocationValue} onChange={(event) => updateAllocation(index, { allocationValue: Number(event.target.value) })} />
                  <button className="icon-button danger" onClick={() => removeAllocation(index)} title="Remove allocation" type="button">
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
