import { useState } from "react";
import { DatabaseBackup, RotateCcw, UploadCloud } from "lucide-react";
import type { MutateFinanceData } from "../api";
import { Panel, StatusPill } from "./Common";

export const BackupRestoreScreen = ({ mutate, refresh }: { mutate: MutateFinanceData; refresh: () => Promise<void> }) => {
  const [message, setMessage] = useState("");

  const restore = async (file?: File) => {
    if (!file) return;
    if (!window.confirm("Restore this backup and replace the current local data?")) return;
    const text = await file.text();
    await mutate("/api/restore", { method: "POST", body: text });
    await refresh();
    setMessage("Backup restored.");
  };

  const reset = async () => {
    const confirmation = window.prompt('Type "RESET" to replace local data with the sample data set.');
    if (confirmation !== "RESET") return;
    await mutate("/api/reset", { method: "POST", body: JSON.stringify({}) });
    setMessage("Local data reset to sample data.");
  };

  return (
    <div className="screen-grid two-column">
      <Panel title="Full Backup">
        <div className="backup-card">
          <DatabaseBackup size={40} />
          <div>
            <strong>Complete app state</strong>
            <span>Accounts, transactions, transfers, budgets, recurring rules, reconciliation records, tax markers, notes, and settings.</span>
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
            <input type="file" accept=".json,application/json" onChange={(event) => restore(event.target.files?.[0])} />
          </label>
        </div>
      </Panel>

      <Panel title="Reset Local Data" className="span-2">
        <div className="danger-zone">
          <div>
            <strong>Replace local data with seed data</strong>
            <span>This is destructive. Export a backup first if the current data matters.</span>
          </div>
          <button className="button danger" onClick={reset}>
            <RotateCcw size={16} />
            Reset
          </button>
        </div>
        {message && <StatusPill tone="info">{message}</StatusPill>}
      </Panel>
    </div>
  );
};
