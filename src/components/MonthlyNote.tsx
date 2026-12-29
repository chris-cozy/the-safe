import { useState } from "react";
import { Pencil, Save } from "lucide-react";
import type { MutateFinanceData } from "../api";

type Props = { month: string; label: string; notes: string; mutate: MutateFinanceData };

export function MonthlyNote({ month, label, notes, mutate }: Props) {
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const cancel = () => {
    setDraft(undefined);
    setError("");
  };
  const save = async () => {
    if (saving || draft === undefined) return;
    setSaving(true);
    setError("");
    try {
      await mutate("/api/monthly-reviews", {
        method: "POST",
        body: JSON.stringify({ month, notes: draft })
      });
      setDraft(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save this note.");
    } finally {
      setSaving(false);
    }
  };

  if (draft === undefined) {
    return (
      <div className="monthly-note">
        {notes ? <span>{notes}</span> : <span className="muted">No notes</span>}
        <button className="text-btn" aria-label={`Edit note for ${label}`} onClick={() => setDraft(notes)}>
          <Pencil size={14} /> Edit
        </button>
      </div>
    );
  }

  return (
    <div className="monthly-note-editor">
      <textarea
        autoFocus
        aria-label={`Note for ${label}`}
        rows={3}
        value={draft}
        disabled={saving}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") cancel();
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void save();
        }}
      />
      {error && <span role="alert">{error}</span>}
      <div className="button-row">
        <button className="button small primary" disabled={saving} onClick={save}>
          <Save size={14} /> Save
        </button>
        <button className="button small" disabled={saving} onClick={cancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
