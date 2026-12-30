import { ArrowRight, Plus } from "lucide-react";
import type { MutateFinanceData } from "../api";
import { currency, friendlyMonthLabel } from "../shared/finance";
import type { SuggestedSubscription, SubscriptionReview } from "../shared/subscriptions";
import type { AppData } from "../shared/types";
import { AsyncButton, ConfirmButton, Panel, StatusPill } from "./Common";
import { shortDate } from "./Visuals";

type Props = {
  data: AppData;
  review: SubscriptionReview;
  mutate: MutateFinanceData;
  onAdd: (item: SuggestedSubscription) => void;
};

const labels = {
  add: <StatusPill tone="good">Suggested addition</StatusPill>,
  price: <StatusPill tone="warn">Price change</StatusPill>,
  remove: <StatusPill tone="bad">Possible removal</StatusPill>
};

export function SubscriptionRecommendations({ data, review, mutate, onAdd }: Props) {
  return (
    <Panel title="Subscription recommendations" action={<StatusPill>{friendlyMonthLabel(review.period)}</StatusPill>}>
      {review.items.length === 0 ? (
        <p className="muted">
          {review.expenseCount
            ? `Found ${review.expenseCount} subscription ${review.expenseCount === 1 ? "expense" : "expenses"}. No recommendations to review.`
            : "No subscription expenses found. Choose “Subscriptions” or “Subscription” as the category for expenses and monthly rules."}
        </p>
      ) : (
        <ul className="subscription-recommendations">
          {review.items.map((item) => {
            const name = item.kind === "add" ? item.name || "Unnamed expense" : item.rule.name;
            const accountId = item.kind === "remove" ? item.rule.accountId : item.charge.accountId;
            const account = data.accounts.find((a) => a.id === accountId)?.name ?? "Split accounts";
            const amount = item.kind === "remove" ? item.rule.amount : item.charge.amount;
            return (
              <li key={item.id}>
                {labels[item.kind]}
                <div className="recommendation-detail">
                  <strong>{name}</strong>
                  <small>
                    {account} · {item.kind === "remove"
                      ? `No matching charge for ${shortDate(item.date)}`
                      : `Charged ${shortDate(item.charge.date)}`}
                  </small>
                </div>
                <strong className="recommendation-amount numeric">
                  {item.kind === "price" && (
                    <>
                      <span>{currency(item.rule.amount)}</span>
                      <ArrowRight size={15} aria-label="changed to" />
                    </>
                  )}
                  {currency(amount)}
                </strong>
                <div className="button-row">
                  {item.kind === "add" && (
                    <button className="button small" onClick={() => onAdd(item)}>
                      <Plus size={15} /> Add
                    </button>
                  )}
                  {item.kind === "price" && (
                    <AsyncButton
                      className="button small"
                      onClick={() => mutate(`/api/recurring-rules/${item.rule.id}`, {
                        method: "PUT",
                        body: JSON.stringify({ amount })
                      })}
                    >
                      Update
                    </AsyncButton>
                  )}
                  {item.kind === "remove" && (
                    <ConfirmButton
                      label="Disable rule"
                      className="button small danger"
                      prompt={`Disable ${name}? Check that all ${friendlyMonthLabel(review.period)} charges have been recorded. Existing transactions will stay intact.`}
                      onConfirm={() => mutate(`/api/recurring-rules/${item.rule.id}`, { method: "DELETE" })}
                    >
                      Disable
                    </ConfirmButton>
                  )}
                  <AsyncButton
                    className="button small ghost"
                    title="Hide this recommendation for this month"
                    onClick={() => mutate("/api/subscription-dismissals", {
                      method: "POST",
                      body: JSON.stringify({ id: item.id })
                    })}
                  >
                    {item.kind === "remove" ? "Keep" : "Dismiss"}
                  </AsyncButton>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
