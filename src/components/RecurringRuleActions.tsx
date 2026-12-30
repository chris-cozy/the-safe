import { Trash2 } from "lucide-react";
import type { MutateFinanceData } from "../api";
import type { RecurringRule } from "../shared/types";
import { AsyncButton, ConfirmButton } from "./Common";

type Props = {
  rule: RecurringRule;
  mutate: MutateFinanceData;
  reviewMonth?: string;
};

export function RecurringRuleActions({ rule, mutate, reviewMonth }: Props) {
  const path = `/api/recurring-rules/${encodeURIComponent(rule.id)}`;
  const reminder = reviewMonth ? `Check that all ${reviewMonth} charges have been recorded. ` : "";
  return (
    <>
      {rule.active ? (
        <ConfirmButton
          label="Disable rule"
          className="button small"
          prompt={`Disable “${rule.name}”? ${reminder}This stops projections and keeps the rule available to enable again. Existing transactions will stay intact.`}
          onConfirm={() => mutate(path + "?action=disable", { method: "DELETE" })}
        >
          Disable
        </ConfirmButton>
      ) : (
        <AsyncButton
          className="button small"
          aria-label="Enable rule"
          onClick={() => mutate(path, { method: "PUT", body: JSON.stringify({ active: true }) })}
        >
          Enable
        </AsyncButton>
      )}
      <ConfirmButton
        label="Delete rule"
        className="button small ghost danger"
        prompt={`Delete “${rule.name}”? ${reminder}This removes the rule from your list and projections. Existing transactions will stay intact. You can’t undo this here.`}
        onConfirm={() => mutate(path + "?action=delete", { method: "DELETE" })}
      >
        {!reviewMonth && <Trash2 size={15} />}
        Delete
      </ConfirmButton>
    </>
  );
}
