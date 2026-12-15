import { AccountIcon } from "./Visuals";
import { useMemo, useState } from "react";
import { Archive, CheckCircle2, Pencil, PlusCircle, Save } from "lucide-react";
import type { MutateFinanceData } from "../api";
import type { Account, AccountType, AppData } from "../shared/types";
import { calculateAccountBalance, currency, monthKey } from "../shared/finance";
import { AsyncButton, ConfirmButton, EmptyState, Field, Modal, Panel, StatusPill } from "./Common";

const accountTypes: AccountType[] = ["Bills", "Personal Spending", "Emergency Fund", "Savings", "Investments", "Cash", "Other"];

const emptyAccount = {
  id: "",
  name: "",
  type: "Other" as AccountType,
  startingBalance: 0,
  notes: "",
  archived: false
};

export const AccountsScreen = ({ data, mutate }: { data: AppData; mutate: MutateFinanceData }) => {
  const [draft, setDraft] = useState(emptyAccount);
  const [reconcile, setReconcile] = useState({
    accountId: data.accounts[0]?.id ?? "",
    month: monthKey(new Date()),
    actualEndingBalance: 0,
    notes: ""
  });
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [reconciliationModalOpen, setReconciliationModalOpen] = useState(false);

  const editing = Boolean(draft.id);
  const selectedAccount = data.accounts.find((account) => account.id === reconcile.accountId);
  const calculatedEndingBalance = selectedAccount ? calculateAccountBalance(selectedAccount, data.transactions, data.transfers) : 0;

  const sortedAccounts = useMemo(
    () => [...data.accounts].sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name)),
    [data.accounts]
  );

  const openNewAccountModal = () => {
    setDraft({ ...emptyAccount });
    setAccountModalOpen(true);
  };

  const openEditAccountModal = (account: Account) => {
    setDraft({ ...account });
    setAccountModalOpen(true);
  };

  const closeAccountModal = () => {
    setDraft({ ...emptyAccount });
    setAccountModalOpen(false);
  };

  const openReconciliationModal = () => {
    const accountId = reconcile.accountId || data.accounts[0]?.id || "";
    const account = data.accounts.find((item) => item.id === accountId);
    setReconcile((current) => ({
      ...current,
      accountId,
      actualEndingBalance: account ? calculateAccountBalance(account, data.transactions, data.transfers) : current.actualEndingBalance
    }));
    setReconciliationModalOpen(true);
  };

  const updateReconciliationAccount = (accountId: string) => {
    const account = data.accounts.find((item) => item.id === accountId);
    setReconcile({
      ...reconcile,
      accountId,
      actualEndingBalance: account ? calculateAccountBalance(account, data.transactions, data.transfers) : 0
    });
  };

  const saveAccount = async () => {
    const payload = JSON.stringify(draft);
    if (editing) {
      await mutate(`/api/accounts/${draft.id}`, { method: "PUT", body: payload });
    } else {
      await mutate("/api/accounts", { method: "POST", body: payload });
    }
    closeAccountModal();
  };

  const saveReconciliation = async () => {
    await mutate("/api/reconciliations", {
      method: "POST",
      body: JSON.stringify({
        ...reconcile,
        startingBalance: selectedAccount?.startingBalance ?? 0,
        calculatedEndingBalance,
        actualEndingBalance: Number(reconcile.actualEndingBalance)
      })
    });
    setReconcile((current) => ({ ...current, actualEndingBalance: calculatedEndingBalance, notes: "" }));
    setReconciliationModalOpen(false);
  };

  return (
    <div className="screen-stack accounts-screen">
      <Panel
        title={`Accounts (${sortedAccounts.length})`}
        className="accounts-primary-panel"
        action={
          <div className="button-row accounts-actions">
            <button className="button primary" onClick={openNewAccountModal}>
              <PlusCircle size={16} />
              Add account
            </button>
            <button className="button" onClick={openReconciliationModal} disabled={!data.accounts.length}>
              <CheckCircle2 size={16} />
              Reconcile
            </button>
          </div>
        }
      >
        {sortedAccounts.length ? (
          <div className="table-wrap accounts-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Starting</th>
                  <th>Calculated</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedAccounts.map((account) => {
                  const balance = calculateAccountBalance(account, data.transactions, data.transfers);
                  return (
                    <tr key={account.id}>
                      <td>
                        <div className="account-name">
                          <AccountIcon type={account.type} />
                          <div>
                            <strong>{account.name}</strong>
                            <span className="muted">{account.notes}</span>
                          </div>
                        </div>
                      </td>
                      <td>{account.type}</td>
                      <td className="numeric">{currency(account.startingBalance)}</td>
                      <td className="numeric balance">{currency(balance)}</td>
                      <td>{account.archived ? <StatusPill>Archived</StatusPill> : <StatusPill tone="good">Active</StatusPill>}</td>
                      <td className="actions-cell">
                        <button className="button small ghost" onClick={() => openEditAccountModal(account)} title="Edit account">
                          <Pencil size={15} />
                          Edit Account
                        </button>
                        {!account.archived && (
                          <ConfirmButton
                            label={"Archive " + account.name}
                            prompt="Existing transactions will stay intact."
                            onConfirm={() => mutate("/api/accounts/" + account.id, { method: "DELETE" })}
                          >
                            <Archive size={15} />
                          </ConfirmButton>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No accounts yet" detail="Add an account to start tracking balances." />
        )}
      </Panel>

      <Panel title="Reconciliation Records">
        {data.reconciliationRecords.length ? (
          <div className="table-wrap">
            <table data-responsive="true">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Account</th>
                  <th>Calculated</th>
                  <th>Actual</th>
                  <th>Difference</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.reconciliationRecords.map((record) => (
                  <tr key={record.id}>
                    <td data-label="Month">{record.month}</td>
                    <td data-label="Account">{data.accounts.find((account) => account.id === record.accountId)?.name}</td>
                    <td data-label="Calculated" className="numeric">
                      {currency(record.calculatedEndingBalance)}
                    </td>
                    <td data-label="Actual" className="numeric">
                      {currency(record.actualEndingBalance)}
                    </td>
                    <td data-label="Difference" className="numeric">
                      {currency(record.difference)}
                    </td>
                    <td data-label="Status">
                      <StatusPill tone={record.status === "balanced" ? "good" : "warn"}>{record.status.replace("_", " ")}</StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No reconciliation records" detail="Completed reconciliations will appear here." />
        )}
      </Panel>

      {accountModalOpen && (
        <Modal
          title={editing ? "Edit Account" : "Add New Account"}
          onClose={closeAccountModal}
          footer={
            <>
              <button className="button ghost" onClick={closeAccountModal}>
                Cancel
              </button>
              <AsyncButton className="button primary" onClick={saveAccount} disabled={!draft.name.trim()}>
                <Save size={16} />
                {editing ? "Save Account" : "Create Account"}
              </AsyncButton>
            </>
          }
        >
          <div className="form-grid">
            <Field label="Name">
              <input
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                placeholder="Emergency Fund"
              />
            </Field>
            <Field label="Type">
              <select value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value as AccountType })}>
                {accountTypes.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </Field>
            <Field label="Starting Balance">
              <input
                type="number"
                step="0.01"
                value={draft.startingBalance}
                onChange={(event) => setDraft({ ...draft, startingBalance: Number(event.target.value) })}
              />
            </Field>
            <Field label="Notes">
              <textarea value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} rows={4} />
            </Field>
            <label className="check-row">
              <input
                type="checkbox"
                checked={draft.archived}
                onChange={(event) => setDraft({ ...draft, archived: event.target.checked })}
              />
              Archived
            </label>
          </div>
        </Modal>
      )}

      {reconciliationModalOpen && (
        <Modal
          title="Reconcile Account Balance"
          onClose={() => setReconciliationModalOpen(false)}
          footer={
            <>
              <button className="button ghost" onClick={() => setReconciliationModalOpen(false)}>
                Cancel
              </button>
              <AsyncButton className="button primary" onClick={saveReconciliation} disabled={!reconcile.accountId}>
                <CheckCircle2 size={16} />
                Reconcile Account
              </AsyncButton>
            </>
          }
        >
          <div className="form-grid">
            <Field label="Account">
              <select value={reconcile.accountId} onChange={(event) => updateReconciliationAccount(event.target.value)}>
                {data.accounts.map((account) => (
                  <option value={account.id} key={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Month">
              <input type="month" value={reconcile.month} onChange={(event) => setReconcile({ ...reconcile, month: event.target.value })} />
            </Field>
            <Field label="Calculated Ending">
              <input value={currency(calculatedEndingBalance)} readOnly />
            </Field>
            <Field label="Actual Ending">
              <input
                type="number"
                step="0.01"
                value={reconcile.actualEndingBalance}
                onChange={(event) => setReconcile({ ...reconcile, actualEndingBalance: Number(event.target.value) })}
              />
            </Field>
            <Field label="Notes">
              <textarea rows={3} value={reconcile.notes} onChange={(event) => setReconcile({ ...reconcile, notes: event.target.value })} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
};
