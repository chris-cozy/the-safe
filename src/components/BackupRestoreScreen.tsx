import { useState } from "react";
import { DatabaseBackup, RotateCcw, UploadCloud } from "lucide-react";
import type { MutateFinanceData } from "../api";
import { Modal, Field, Panel, StatusPill } from "./Common";

export const BackupRestoreScreen = ({ mutate, refresh }: { mutate: MutateFinanceData; refresh: () => Promise<void> }) => {
  const [message, setMessage] = useState("");

  const [pending, setPending] = useState<File | "reset" | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => {
    setPending(null);
    setConfirmation("");
    setError("");
  };
  const confirm = async () => {
    if (!pending || (pending === "reset" && confirmation !== "RESET")) return;
    setBusy(true);
    try {
      if (pending === "reset") {
        await mutate("/api/reset", { method: "POST", body: "{}" });
        setMessage("Local data reset to sample data.");
      } else {
        const body = await pending.text();
        JSON.parse(body);
        await mutate("/api/restore", { method: "POST", body });
        await refresh();
        setMessage("Backup restored.");
      }
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen-grid two-column">
      <Panel title="Full Backup">
        <div className="backup-card">
          <DatabaseBackup size={40} />
          <div>
            <strong>Complete app state</strong>
            <span>
              Accounts, transactions, payees, transfers, budgets, recurring rules, reconciliation records, tax markers, notes, and settings.
            </span>
          </div>
          <a className="button primary" href="/api/backup">
            Download Backup
          </a>
        </div>
      </Panel>

      <Panel title="Restore">
        <div className="backup-card">
          <UploadCloud size={40} />
          <div>
            <strong>Restore JSON backup</strong>
            <span>Restoring replaces the current local data file.</span>
          </div>
          <label className="button primary file-button">
            <UploadCloud size={16} />
            Choose Backup
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                setPending(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </Panel>

      <Panel title="Reset Local Data" className="span-2">
        <div className="danger-zone">
          <div>
            <strong>Replace local data with seed data</strong>
            <span>This is destructive. Export a backup first if the current data matters.</span>
          </div>
          <button className="button danger" onClick={() => setPending("reset")}>
            <RotateCcw size={16} />
            Reset
          </button>
        </div>
        {message && <StatusPill tone="info">{message}</StatusPill>}
      </Panel>
      {pending && (
        <Modal
          title={pending === "reset" ? "Reset local data" : "Restore backup"}
          onClose={() => !busy && close()}
          footer={
            <>
              <button className="button" onClick={close} disabled={busy}>
                Cancel
              </button>
              <button className="button danger" onClick={confirm} disabled={busy || (pending === "reset" && confirmation !== "RESET")}>
                {pending === "reset" ? "Reset" : "Replace data"}
              </button>
            </>
          }
        >
          <p>
            {pending === "reset" ? "Replace your entire ledger with sample data?" : "Replace your entire ledger with " + pending.name + "?"}{" "}
            Download a backup first to keep a copy of your current ledger.
          </p>
          {pending === "reset" && (
            <Field label="Type RESET to confirm">
              <input value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
            </Field>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </div>
  );
};
