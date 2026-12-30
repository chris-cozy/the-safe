import { useId, useState } from "react";
import { Check, ChevronDown, GitMerge, Pencil, Plus, Search } from "lucide-react";
import { cleanName, nameKey, payeeInput, withoutPayeePrefix } from "../shared/payees";
import { currency } from "../shared/finance";
import type { AppData, Payee, Transaction } from "../shared/types";
import type { MutateFinanceData } from "../api";
import { Field, Modal, Panel } from "./Common";

type Props = { data: AppData; mutate: MutateFinanceData };

export function PayeeField({ data, value, change }: { data: AppData; value: string; change: (name: string) => void }) {
  return <SearchableNameField label="Payee" options={data.payees} value={value} change={change} />;
}

export function SearchableNameField({
  label,
  options,
  value,
  change
}: {
  label: string;
  options: { id: string; name: string }[];
  value: string;
  change: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const list = useId();
  const query = nameKey(value);
  const matched = options.filter((option) => nameKey(option.name).includes(query));
  const create = query !== "" && !matched.some((p) => nameKey(p.name) === query);
  const choose = (name: string) => {
    change(name);
    setOpen(false);
    setIndex(-1);
  };
  function move(next: number) {
    setIndex(next);
    document.getElementById(list + next)?.scrollIntoView({ block: "nearest" });
  }
  return (
    <div
      className="field combobox"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <label htmlFor={list + "input"}>{label}</label>
      <div className="input-icon">
        <input
          id={list + "input"}
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? list : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open && index >= 0 ? list + index : undefined}
          autoComplete="off"
          value={value}
          placeholder="Select or add"
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            change(e.target.value);
            setIndex(-1);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              move(Math.max(-1, Math.min(matched.length - (create ? 0 : 1), index + (e.key === "ArrowDown" ? 1 : -1))));
            }
            if (e.key === "Enter" && open) {
              e.preventDefault();
              choose(matched[index]?.name ?? cleanName(value));
            }
          }}
        />
        <ChevronDown size={15} />
      </div>
      {open && (
        <div className="popover options" role="listbox" id={list}>
          {matched.map((p, i) => (
            <button
              type="button"
              role="option"
              aria-selected={nameKey(p.name) === nameKey(value)}
              className={i === index ? "highlight" : ""}
              key={p.id}
              id={list + i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(p.name)}
            >
              {p.name}
              {nameKey(p.name) === nameKey(value) && <Check size={15} />}
            </button>
          ))}
          {create && (
            <button
              type="button"
              role="option"
              id={list + matched.length}
              className={index === matched.length ? "highlight" : ""}
              aria-selected="false"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(cleanName(value))}
            >
              <Plus size={16} />
              Create “{cleanName(value)}” on save
            </button>
          )}
          {!matched.length && !create && <small>Enter a name to save a new {label.toLowerCase()}.</small>}
        </div>
      )}
    </div>
  );
}

export function PayeeSettings({ data, mutate }: Props) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Payee | "new" | null>(null);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const open = (p: Payee | "new", merge = false) => {
    setName(p === "new" ? "" : p.name);
    setTarget("");
    setMerging(merge);
    setError("");
    setEditing(p);
  };
  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const path = editing === "new" ? "" : "/" + editing.id + (merging ? "/merge" : "");
      await mutate("/api/payees" + path, {
        method: editing === "new" || merging ? "POST" : "PUT",
        body: JSON.stringify(merging ? { targetPayeeId: target } : { name })
      });
      setEditing(null);
      setQuery("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const counts = new Map<string, number>();
  data.transactions.forEach((t) => {
    if (t.payeeId) counts.set(t.payeeId, (counts.get(t.payeeId) ?? 0) + 1);
  });
  const visible = data.payees.filter((p) => nameKey(p.name).includes(nameKey(query)));
  return (
    <Panel
      title={"Payees (" + data.payees.length + ")"}
      className="span-full"
      action={
        <button className="button primary" onClick={() => open("new")}>
          <Plus size={17} />
          Add payee
        </button>
      }
    >
      <label className="search-field">
        <Search size={17} />
        <input placeholder="Search payees" aria-label="Search payees" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <div className="table-wrap">
        <table data-responsive="true">
          <thead>
            <tr>
              <th>Name</th>
              <th>Transactions</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((p) => (
              <tr key={p.id}>
                <td data-label="Payee">{p.name}</td>
                <td data-label="Transactions">{counts.get(p.id) ?? 0}</td>
                <td className="actions-cell">
                  <button className="button small" onClick={() => open(p)}>
                    <Pencil size={14} />
                    Rename
                  </button>
                  <button className="button small" disabled={data.payees.length < 2} onClick={() => open(p, true)}>
                    <GitMerge size={14} />
                    Merge
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!visible.length && <p className="muted">{query ? "No matching payees." : "Save a payee when recording an expense or refund."}</p>}
      {editing && (
        <Modal
          title={merging ? "Merge payees" : editing === "new" ? "Add payee" : "Rename payee"}
          onClose={() => !busy && setEditing(null)}
          footer={
            <>
              <button className="button" disabled={busy} onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="button primary" disabled={busy || !(merging ? target : name.trim())} onClick={save}>
                {merging ? "Merge payees" : "Save payee"}
              </button>
            </>
          }
        >
          {merging && editing !== "new" ? (
            <>
              <p>
                Move all {counts.get(editing.id) ?? 0} transactions and any recurring rules from {name} to the selected payee and remove {name} from the list.
              </p>
              <Field label="Keep payee">
                <select value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">Select a payee</option>
                  {data.payees
                    .filter((p) => p.id !== editing.id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </Field>
            </>
          ) : (
            <Field label="Payee name">
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          )}
          {error && <div role="alert">{error}</div>}
        </Modal>
      )}
    </Panel>
  );
}

export function AssignPayee({ data, mutate, rows, close }: Props & { rows: Transaction[]; close: (saved: boolean) => void }) {
  const [name, setName] = useState("");
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true);
    try {
      await mutate("/api/transactions/assign-payee", {
        method: "POST",
        body: JSON.stringify({
          ...payeeInput(data, name),
          transactionIds: rows.map((row) => row.id),
          removePrefix: remove,
          expectedRevision: data.updatedAt
        })
      });
      close(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      size="wide"
      title={"Assign payee to " + rows.length + " selected"}
      onClose={() => !busy && close(false)}
      footer={
        <>
          <button className="button" disabled={busy} onClick={() => close(false)}>
            Cancel
          </button>
          <button className="button primary" disabled={busy || !name.trim() || !rows.length} onClick={save}>
            Confirm assignment
          </button>
        </>
      }
    >
      <div className="assign-input">
        <PayeeField data={data} value={name} change={setName} />
      </div>
      <label className="check-row">
        <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} />
        Remove matching payee from description
      </label>
      {error && <div role="alert">{error}</div>}
      <div className="table-wrap">
        <table data-responsive="true">
          <thead>
            <tr>
              <th>Date</th>
              <th>Current payee</th>
              <th>Description</th>
              <th>New description</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td data-label="Date">{t.date}</td>
                <td data-label="Current payee">{data.payees.find((p) => p.id === t.payeeId)?.name || "—"}</td>
                <td data-label="Description">{t.notes}</td>
                <td data-label="New description">{remove ? withoutPayeePrefix(t.notes, name) : t.notes}</td>
                <td data-label="Amount">{currency(t.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
