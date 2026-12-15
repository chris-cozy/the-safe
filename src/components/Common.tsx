import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { X, CalendarDays, ChevronDown } from "lucide-react";
import { currency, friendlyMonthLabel } from "../shared/finance";

export const Panel = ({
  title,
  action,
  children,
  className = ""
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) => (
  <section className={`panel ${className}`}>
    <div className="panel-header">
      <h2>{title}</h2>
      {action}
    </div>
    {children}
  </section>
);

export const MetricCard = ({
  label,
  value,
  detail,
  tone = "teal"
}: {
  label: string;
  value: string | number;
  detail?: string;
  tone?: "teal" | "amber" | "magenta" | "blue" | "green" | "red";
}) => (
  <article className={`metric-card tone-${tone}`}>
    <span>{label}</span>
    <strong>{typeof value === "number" ? currency(value) : value}</strong>
    {detail && <small>{detail}</small>}
  </article>
);

export const StatusPill = ({
  children,
  tone = "neutral"
}: {
  children: ReactNode;
  tone?: "good" | "warn" | "bad" | "neutral" | "info";
}) => <span className={`status-pill ${tone}`}>{children}</span>;

export const EmptyState = ({ title, detail }: { title: string; detail: string }) => (
  <div className="empty-state">
    <strong>{title}</strong>
    <span>{detail}</span>
  </div>
);

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="field">
    <span>{label}</span>
    {children}
  </label>
);

export const Modal = ({
  title,
  children,
  footer,
  onClose,
  size = "normal"
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  size?: "normal" | "wide" | "sheet";
}) => {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      el.close();
    };
  }, []);
  return (
    <dialog
      className={"modal-panel " + size}
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          const rect = e.currentTarget.getBoundingClientRect();
          if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) onClose();
        }
      }}
    >
      <div className="modal-header">
        <h2 id={titleId}>{title}</h2>
        <button className="icon-button" onClick={onClose} aria-label="Close dialog">
          <X size={19} />
        </button>
      </div>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-actions">{footer}</div>}
    </dialog>
  );
};

export function AsyncButton({
  onClick,
  disabled,
  ...props
}: Omit<ComponentProps<"button">, "onClick"> & { onClick: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async () => {
    setBusy(true);
    setError("");
    try {
      await onClick();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save changes.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {error && <span role="alert">{error}</span>}
      <button type="button" {...props} disabled={disabled || busy} aria-busy={busy} onClick={run} />
    </>
  );
}

export function ConfirmButton({
  label,
  prompt,
  onConfirm,
  children,
  className = "icon-button danger"
}: {
  label: string;
  prompt: string;
  onConfirm: () => Promise<unknown>;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => {
    if (!busy) {
      setOpen(false);
      setError("");
    }
  };
  return (
    <>
      <button type="button" className={className} aria-label={label} title={label} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && (
        <Modal
          title={label}
          onClose={close}
          footer={
            <>
              <button className="button" disabled={busy} onClick={close}>
                Cancel
              </button>
              <button
                className="button danger"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onConfirm();
                    setOpen(false);
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {label}
              </button>
            </>
          }
        >
          <p>{prompt}</p>
          {error && <div role="alert">{error}</div>}
        </Modal>
      )}
    </>
  );
}

export function MonthPicker({ value, onChange }: { value: string; onChange: (period: string) => void }) {
  return (
    <label className="month-picker">
      <CalendarDays size={18} />
      {friendlyMonthLabel(value)}
      <ChevronDown size={16} />
      <input
        aria-label="Select month"
        type="month"
        value={value}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        onClick={(e) => {
          if ("showPicker" in e.currentTarget) e.currentTarget.showPicker();
        }}
      />
    </label>
  );
}

export const moneyInputValue = (value: number | string) => (Number.isFinite(Number(value)) ? String(value) : "0");
