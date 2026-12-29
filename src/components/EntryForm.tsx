import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Copy, Delete, Trash2, X } from "lucide-react";
import type { MutateFinanceData } from "../api";
import type { AppData, Transaction, TransactionType, Transfer } from "../shared/types";
import { currency, todayIso } from "../shared/finance";
import { describeEntry, payeeInput, supportsPayee } from "../shared/payees";
import { ConfirmButton, Field, Modal } from "./Common";
import { PayeeField } from "./Payees";
import { EntryIcon, SignedAmount, shortDate } from "./Visuals";

export type Entry = { kind: "transaction"; original: Transaction } | { kind: "transfer"; original: Transfer };
type Props = {
  data: AppData;
  mutate: MutateFinanceData;
  entry?: Entry;
  accountId?: string;
  categoryId?: string;
  onClose: () => void;
  onNext?: (updated?: AppData) => void;
  inline?: boolean;
};

const otherTypes: TransactionType[] = ["refund", "adjustment", "investment_contribution"];
const types: TransactionType[] = ["expense", "income", ...otherTypes];
const commonTypes: TransactionType[] = ["expense", "income", "transfer"];
const label = (type: string) => (type[0].toUpperCase() + type.slice(1)).replace("_", " ");

function lastEntryDate(data: AppData) {
  // Ledger rows are sorted by transaction date. A newly entered backdated item should win.
  let latest: Transaction | Transfer | undefined;
  for (const list of [data.transactions, data.transfers]) {
    for (const item of list) {
      if (item.deletedAt) continue;
      if (
        !latest ||
        (item.createdAt ?? "") > (latest.createdAt ?? "") ||
        (item.createdAt === latest.createdAt && item.date > latest.date)
      ) {
        latest = item;
      }
    }
  }
  return latest?.date ?? todayIso();
}

function NumberPad({ set, value, signed }: { value: string; set: (v: string) => void; signed: boolean }) {
  function press(key: string) {
    if (key === "delete") return set(value.slice(0, -1));
    if (key === "±") return set(value.startsWith("-") ? value.slice(1) : "-" + value);
    const next = value + key;
    if (/^-?\d*\.?\d{0,2}$/.test(next)) set(next);
  }
  return (
    <div className="number-pad">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "delete", ...(signed ? ["±"] : [])].map((key) => (
        <button type="button" key={key} aria-label={key === "delete" ? "Backspace" : key} onClick={() => press(key)}>
          {key === "delete" ? <Delete /> : key}
        </button>
      ))}
    </div>
  );
}

export function EntryForm({ data, mutate, entry, accountId, categoryId, onClose, onNext, inline }: Props) {
  const tx = entry?.kind === "transaction" ? entry.original : undefined;
  const transfer = entry?.kind === "transfer" ? entry.original : undefined;
  const accounts = data.accounts;
  const initialAccount =
    tx?.accountId ?? transfer?.sourceAccountId ?? accountId ?? accounts.find((a) => !a.archived)?.id ?? accounts[0]?.id ?? "";
  const [type, setType] = useState<TransactionType>(tx?.type ?? (transfer ? "transfer" : "expense"));
  const [amount, setAmount] = useState(entry ? String(entry.original.amount) : "");
  const [day, setDay] = useState(() => entry?.original.date ?? lastEntryDate(data));
  const amountInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!entry) amountInput.current?.focus();
  }, [entry, inline]);
  const [account, setAccount] = useState(initialAccount);
  const [destination, setDestination] = useState(transfer?.destinationAccountId ?? accounts.find((a) => a.id !== initialAccount)?.id ?? "");
  const [status, setStatus] = useState(transfer?.status ?? "posted");
  const [payee, setPayee] = useState(data.payees.find((p) => p.id === tx?.payeeId)?.name ?? "");
  const [category, setCategory] = useState(
    tx?.categoryId ?? (entry ? "" : (categoryId ?? data.categories.find((c) => !c.archived && c.type === "expense")?.id ?? ""))
  );
  const [notes, setNotes] = useState(entry?.original.notes ?? "");
  const [tags, setTags] = useState(entry?.original.tags ?? []);
  const [incomeSource, setSource] = useState(tx?.incomeSource ?? "");
  const [tax, setTax] = useState(tx?.taxRelevant ?? false);
  const [reviewed, setReviewed] = useState(tx?.reviewed ?? false);
  const [reconciled, setReconciled] = useState(tx?.reconciled ?? false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isTransfer = type === "transfer" && !tx;
  const isOther = otherTypes.includes(type);
  const reviewable = tx && !tx.reviewed && !!onNext;
  const path = (isTransfer ? "/api/transfers" : "/api/transactions") + (entry ? "/" + entry.original.id : "");
  const valid =
    !!account &&
    !!day &&
    Number.isFinite(Number(amount)) &&
    (type === "adjustment" ? Number(amount) !== 0 : Number(amount) > 0) &&
    (!isTransfer || (!!destination && destination !== account));
  const close = () => {
    if (!busy) onClose();
  };
  const save = async (next: boolean) => {
    if (!valid || busy) return;
    setBusy(true);
    const base = { amount: Number(amount), date: day, tags, notes };
    const payload = isTransfer
      ? { ...base, sourceAccountId: account, destinationAccountId: destination, status }
      : {
          ...base,
          type,
          accountId: account,
          categoryId: category || null,
          incomeSource: type === "income" ? incomeSource : "",
          taxRelevant: tax,
          reviewed: next || reviewed,
          reconciled,
          ...(supportsPayee(type) ? payeeInput(data, payee) : { payeeId: null })
        };
    try {
      const updated = await mutate(path, { method: entry ? "PUT" : "POST", body: JSON.stringify(payload) });
      if (next && onNext) onNext(updated);
      else onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const switchType = (next: TransactionType) => {
    setType(next);
    if (!entry && next !== "transfer")
      setCategory(data.categories.find((c) => !c.archived && c.type === (next === "income" ? "income" : "expense"))?.id ?? "");
  };
  const options = accounts.map((a) => (
    <option value={a.id} key={a.id}>
      {a.name}
    </option>
  ));
  const title = !entry ? "Add entry" : isTransfer ? "Edit transfer" : reviewable ? "Review entry" : "Edit transaction";
  const statusField = (
    <Field label="Status">
      <select value={status} onChange={(e) => setStatus(e.target.value as Transfer["status"])}>
        {["scheduled", "posted", "reconciled"].map((s) => (
          <option key={s} value={s}>
            {label(s)}
          </option>
        ))}
      </select>
    </Field>
  );
  const fields: ReactNode = (
    <>
      {entry && (
        <div className="entry-summary">
          <div>
            <EntryIcon data={data} entry={tx} />
            {tx ? describeEntry(data, tx) : transfer?.notes || "Transfer"}
          </div>
          {tx ? <SignedAmount entry={tx} /> : <strong>{currency(entry.original.amount)}</strong>}
          <small>
            {shortDate(entry.original.date)} · {accounts.find((a) => a.id === initialAccount)?.name}
          </small>
        </div>
      )}
      {!entry && (
        <div className="segmented entry-types" role="group" aria-label="Transaction type">
          {commonTypes.map((t) => (
            <button key={t} aria-pressed={type === t} className={type === t ? "active" : ""} onClick={() => switchType(t)}>
              {label(t)}
            </button>
          ))}
          <label className={"other-type" + (isOther ? " active" : "")}>
            {isOther ? label(type) : "Other"}
            <ChevronDown size={14} />
            <select
              aria-label="Other transaction type"
              value={isOther ? type : ""}
              onChange={(e) => switchType(e.target.value as TransactionType)}
            >
              <option value="" hidden disabled>
                Other
              </option>
              {otherTypes.map((t) => (
                <option key={t} value={t}>
                  {label(t)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="form-grid entry-fields" data-type={type}>
        <label className="field amount-input">
          <span>Amount</span>
          <div className="money-field">
            $
            <input
              ref={amountInput}
              aria-label="Amount"
              type="text"
              inputMode={!entry && matchMedia("(max-width:1030px)").matches ? "none" : "decimal"}
              value={amount}
              placeholder="0.00"
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
        </label>
        <Field label="Date">
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </Field>
        {supportsPayee(type) && <PayeeField data={data} value={payee} change={setPayee} />}
        {type === "income" && (
          <Field label="Income source">
            <input list="sources" value={incomeSource} onChange={(e) => setSource(e.target.value)} />
            <datalist id="sources">
              {Array.from(new Set(data.transactions.map((t) => t.incomeSource).filter(Boolean))).map((source) => (
                <option key={source} value={source} />
              ))}
            </datalist>
          </Field>
        )}
        {!isTransfer && (
          <Field label="Category">
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Uncategorized</option>
              {data.categories
                .filter((c) => !c.archived || c.id === category)
                .map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </Field>
        )}
        <Field label={isTransfer ? "Source" : "Account"}>
          <select value={account} onChange={(e) => setAccount(e.target.value)}>
            {options}
          </select>
        </Field>
        {isTransfer && (
          <Field label="Destination">
            <select value={destination} onChange={(e) => setDestination(e.target.value)}>
              {options}
            </select>
          </Field>
        )}
        {!entry && isTransfer && statusField}
        <Field label="Description">
          <textarea rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes" />
        </Field>
        {tx && (
          <label className="check-row">
            <input type="checkbox" checked={tax} onChange={(e) => setTax(e.target.checked)} />
            Tax relevant
          </label>
        )}
      </div>
      {entry && (
        <details className="more-fields">
          <summary>More details</summary>
          <div className="form-grid">
            {isTransfer ? (
              statusField
            ) : (
              <Field label="Type">
                <select value={type} disabled={!!tx?.depositGroupId} onChange={(e) => switchType(e.target.value as TransactionType)}>
                  {types.map((t) => (
                    <option key={t} value={t}>
                      {label(t)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Tags">
              <select multiple value={tags} onChange={(e) => setTags(Array.from(e.target.selectedOptions, (o) => o.value))}>
                {data.tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            {!isTransfer && (
              <>
                <label className="check-row">
                  <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
                  Reviewed
                </label>
                <label className="check-row">
                  <input type="checkbox" checked={reconciled} onChange={(e) => setReconciled(e.target.checked)} />
                  Reconciled
                </label>
              </>
            )}
          </div>
          <div className="button-row">
            {tx && (
              <button
                className="button small"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await mutate(path + "/duplicate", { method: "POST", body: "{}" });
                    onClose();
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Copy size={15} />
                Duplicate
              </button>
            )}
            <ConfirmButton
              className="button small danger"
              label="Delete entry"
              prompt="Delete this ledger entry?"
              onConfirm={async () => {
                await mutate(path, { method: "DELETE" });
                onClose();
              }}
            >
              <Trash2 size={15} />
              Delete
            </ConfirmButton>
          </div>
        </details>
      )}
      {!entry && <NumberPad value={amount} set={setAmount} signed={type === "adjustment"} />}
      {!account && <p className="muted">Create an account first.</p>}
      {isTransfer && (!destination || account === destination) && <p role="alert">Choose two different accounts.</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
  const actions = (
    <>
      {reviewable && (
        <button className="button ghost" disabled={busy} onClick={() => onNext?.()}>
          Skip for now
        </button>
      )}
      <button className={"button " + (reviewable ? "" : "primary")} disabled={!valid || busy} onClick={() => save(false)}>
        {entry ? "Save changes" : "Save " + type.replace("_", " ")}
      </button>
      {reviewable && (
        <button className="button primary" disabled={!valid || busy} onClick={() => save(true)}>
          <Check size={18} />
          Save & next
        </button>
      )}
    </>
  );
  return inline ? (
    <aside
      className="panel entry-editor"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
    >
      <div className="panel-header">
        <h2>{title}</h2>
        <button aria-label="Close editor" onClick={close}>
          <X size={20} />
        </button>
      </div>
      {fields}
      <div className="editor-actions">{actions}</div>
    </aside>
  ) : (
    <Modal size="sheet" title={title} onClose={close} footer={actions}>
      {fields}
    </Modal>
  );
}
