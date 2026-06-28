import { useEffect, useId, type ReactNode } from "react";
import { X } from "lucide-react";
import { currency } from "../shared/finance";

export const Panel = ({ title, action, children, className = "" }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) => (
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

export const StatusPill = ({ children, tone = "neutral" }: { children: ReactNode; tone?: "good" | "warn" | "bad" | "neutral" | "info" }) => (
  <span className={`status-pill ${tone}`}>{children}</span>
);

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

export const Modal = ({ title, children, footer, onClose }: { title: string; children: ReactNode; footer?: ReactNode; onClose: () => void }) => {
  const titleId = useId();

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section className="modal-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-header">
          <h2 id={titleId}>{title}</h2>
          <button className="icon-button" onClick={onClose} title="Close dialog" aria-label="Close dialog">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-actions">{footer}</div>}
      </section>
    </div>
  );
};

export const moneyInputValue = (value: number | string) => (Number.isFinite(Number(value)) ? String(value) : "0");
