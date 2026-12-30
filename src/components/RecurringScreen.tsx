import { useState } from "react";
import { Pencil, Plus, PlusCircle, Save, Trash2 } from "lucide-react";
import type { MutateFinanceData } from "../api";
import { newAllocationId } from "../allocationId";
import type { AllocationRule, AppData, Frequency, RecurringRule, TransactionType } from "../shared/types";
import { currency, todayIso } from "../shared/finance";
import { payeeInput } from "../shared/payees";
import type { SuggestedSubscription, SubscriptionReview } from "../shared/subscriptions";
import { PayeeField } from "./Payees";
import { SubscriptionRecommendations } from "./SubscriptionRecommendations";
import { AsyncButton, ConfirmButton, EmptyState, Field, Modal, Panel, StatusPill } from "./Common";

const frequencies: Frequency[] = ["weekly", "bi-weekly", "semi-monthly", "monthly", "quarterly", "yearly", "custom"];
const recurringTypes: TransactionType[] = ["income", "expense", "transfer", "refund", "adjustment", "investment_contribution"];

type RecurringDraft = Omit<RecurringRule, "createdAt" | "updatedAt" | "endDate" | "accountId" | "categoryId" | "customIntervalDays"> & {
  customIntervalDays: number;
  endDate: string;
  accountId?: string;
  categoryId?: string;
  payee: string;
  recommendationId?: string;
};

const blankRule = (accountId?: string, categoryId?: string): RecurringDraft => ({
  id: "",
  name: "",
  payee: "",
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

export const RecurringScreen = ({ data, mutate, review }: { data: AppData; mutate: MutateFinanceData; review: SubscriptionReview }) => {
  const [draft, setDraft] = useState<RecurringDraft>(() => blankRule(data.accounts[0]?.id, data.categories[0]?.id));
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const editing = Boolean(draft.id);

  const resetDraft = () => setDraft(blankRule(data.accounts[0]?.id, data.categories[0]?.id));

  const openAddEvent = () => {
    setDraft(blankRule(data.accounts[0]?.id, data.categories[0]?.id));
    setRuleModalOpen(true);
  };

  const openRecommendedRule = ({ id, name, charge }: SuggestedSubscription) => {
    setDraft({
      ...blankRule(charge.accountId, charge.categoryId),
      recommendationId: id,
      name,
      payee: data.payees.find((payee) => payee.id === charge.payeeId)?.name ?? "",
      amount: charge.amount,
      startDate: charge.date,
      tags: charge.tags,
      notes: charge.notes
    });
    setRuleModalOpen(true);
  };

  const openEditRule = (rule: RecurringRule) => {
    setDraft({
      ...rule,
      payee: data.payees.find((payee) => payee.id === rule.payeeId)?.name ?? "",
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
    const { payee, ...fields } = draft;
    const body = JSON.stringify({
      ...fields,
      ...payeeInput(data, draft.transactionType === "expense" ? payee : ""),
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
        {
          id: `local-${newAllocationId()}`,
          destinationAccountId: data.accounts[0]?.id ?? "",
          allocationType: "percentage",
          allocationValue: 0
        }
      ]
    }));
  };

  const updateAllocation = (index: number, patch: Partial<AllocationRule>) => {
    setDraft((current) => ({
      ...current,
      allocationRules: current.allocationRules.map((allocation, allocationIndex) =>
        allocationIndex === index ? { ...allocation, ...patch } : allocation
      )
    }));
  };

  const removeAllocation = (index: number) => {
    setDraft((current) => ({
      ...current,
      allocationRules: current.allocationRules.filter((_, allocationIndex) => allocationIndex !== index)
    }));
  };

  return (
    <div className="screen-stack recurring-screen">
      <SubscriptionRecommendations data={data} review={review} mutate={mutate} onAdd={openRecommendedRule} />
      <Panel
        title="Recurring rules"
        className="recurring-primary-panel"
        action={
          <button className="button primary" onClick={openAddEvent} type="button">
            <PlusCircle size={16} />
            Add rule
          </button>
        }
      >
        {data.recurringRules.length ? (
          <div className="table-wrap recurring-events-table-wrap">
            <table data-responsive="true" className="recurring-events-table">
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
                    <td data-label="Rule">
                      <strong>{rule.name}</strong>
                      <span className="muted">
                        {rule.startDate}
                        {rule.endDate ? ` to ${rule.endDate}` : ""}
                      </span>
                    </td>
                    <td data-label="Type">{rule.transactionType.replace("_", " ")}</td>
                    <td data-label="Frequency">{rule.frequency}</td>
                    <td data-label="Amount" className="numeric">
                      {currency(rule.amount)}
                    </td>
                    <td data-label="Account">
                      {rule.allocationRules.length
                        ? `${rule.allocationRules.length} split lines`
                        : (data.accounts.find((account) => account.id === rule.accountId)?.name ?? "Unassigned")}
                    </td>
                    <td data-label="Status">
                      {rule.active ? <StatusPill tone="good">active</StatusPill> : <StatusPill>inactive</StatusPill>}
                    </td>
                    <td className="actions-cell recurring-actions-cell">
                      <button className="button small ghost" onClick={() => openEditRule(rule)} title="Edit rule" type="button">
                        <Pencil size={15} />
                        Edit Rule
                      </button>
                      {rule.active && (
                        <ConfirmButton
                          label="Disable rule"
                          prompt={"Disable " + rule.name + "? Existing transactions will stay intact."}
                          onConfirm={() => mutate("/api/recurring-rules/" + rule.id, { method: "DELETE" })}
                        >
                          <Trash2 size={15} />
                        </ConfirmButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No recurring events" detail="Add a rule to track scheduled income or expenses." />
        )}
      </Panel>

      {ruleModalOpen && (
        <Modal
          size="wide"
          title={editing ? "Edit recurring rule" : "Add recurring rule"}
          onClose={closeRuleModal}
          footer={
            <>
              <button className="button ghost" onClick={closeRuleModal} type="button">
                Cancel
              </button>
              <AsyncButton className="button primary" onClick={saveRule} disabled={!draft.name.trim() || !draft.amount} type="button">
                <Save size={16} />
                {editing ? "Save rule" : "Create rule"}
              </AsyncButton>
            </>
          }
        >
          <p className="muted">Rules help you plan. Transactions are recorded separately.</p>
          <div className="form-grid recurring-modal-form">
            <Field label="Name">
              <input
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                placeholder="Bi-weekly paycheck"
              />
            </Field>
            <Field label="Type">
              <select
                value={draft.transactionType}
                onChange={(event) => setDraft({ ...draft, transactionType: event.target.value as TransactionType })}
              >
                {recurringTypes.map((type) => (
                  <option value={type} key={type}>
                    {type.replace("_", " ")}
                  </option>
                ))}
              </select>
            </Field>
            {draft.transactionType === "expense" && (
              <PayeeField data={data} value={draft.payee} change={(payee) => setDraft({ ...draft, payee })} />
            )}
            <Field label="Amount">
              <input
                type="number"
                step="0.01"
                value={draft.amount}
                onChange={(event) => setDraft({ ...draft, amount: Number(event.target.value) })}
              />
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
                <input
                  type="number"
                  min={1}
                  value={draft.customIntervalDays}
                  onChange={(event) => setDraft({ ...draft, customIntervalDays: Number(event.target.value) })}
                />
              </Field>
            )}
            <Field label="Start Date">
              <input type="date" value={draft.startDate} onChange={(event) => setDraft({ ...draft, startDate: event.target.value })} />
            </Field>
            <Field label="End Date">
              <input type="date" value={draft.endDate} onChange={(event) => setDraft({ ...draft, endDate: event.target.value })} />
            </Field>
            <Field label="Primary Account">
              <select
                value={draft.accountId ?? ""}
                onChange={(event) => setDraft({ ...draft, accountId: event.target.value || undefined })}
              >
                <option value="">None</option>
                {data.accounts.map((account) => (
                  <option value={account.id} key={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Category">
              <select
                value={draft.categoryId ?? ""}
                onChange={(event) => setDraft({ ...draft, categoryId: event.target.value || undefined })}
              >
                <option value="">Uncategorized</option>
                {data.categories.map((category) => (
                  <option value={category.id} key={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </Field>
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
                  <select
                    value={allocation.destinationAccountId}
                    onChange={(event) => updateAllocation(index, { destinationAccountId: event.target.value })}
                  >
                    {data.accounts.map((account) => (
                      <option value={account.id} key={account.id}>
                        {account.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={allocation.allocationType}
                    onChange={(event) =>
                      updateAllocation(index, { allocationType: event.target.value as AllocationRule["allocationType"] })
                    }
                  >
                    <option value="percentage">%</option>
                    <option value="fixed">$</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    value={allocation.allocationValue}
                    onChange={(event) => updateAllocation(index, { allocationValue: Number(event.target.value) })}
                  />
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
