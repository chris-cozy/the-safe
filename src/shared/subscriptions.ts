import { monthKey, monthlySubscriptions } from "./finance";
import { cleanName, nameKey } from "./payees";
import type { AppData, RecurringRule, Transaction } from "./types";

export type SuggestedSubscription = { id: string; kind: "add"; name: string; charge: Transaction };

export type SubscriptionRecommendation =
  | SuggestedSubscription
  | { id: string; kind: "price"; rule: RecurringRule; charge: Transaction }
  | { id: string; kind: "remove"; rule: RecurringRule; date: string };

export interface SubscriptionReview {
  period: string;
  expenseCount: number;
  items: SubscriptionRecommendation[];
}

const cents = (amount: number) => Math.round(amount * 100);

function matchesCharge(rule: RecurringRule, charge: Transaction, payees: Map<string, string>, key: string, notes: string) {
  if (charge.recurringRuleId) return charge.recurringRuleId === rule.id;
  const sameAccount = rule.accountId === charge.accountId ||
    rule.allocationRules.some((line) => !line.deletedAt && line.destinationAccountId === charge.accountId);
  if (!sameAccount) return false;
  if (rule.payeeId && charge.payeeId) return rule.payeeId === charge.payeeId;

  // Older rules only have a name, and imported expenses may only have notes.
  const ruleName = nameKey(rule.name);
  if (ruleName === key || ruleName === notes) return true;
  if (rule.payeeId) return !!key && key === nameKey(payees.get(rule.payeeId) ?? "");
  return !charge.payeeId && !!notes && notes === nameKey(rule.notes);
}

export function subscriptionRecommendations(data: AppData, current = monthKey(new Date())): SubscriptionReview {
  const [year, month] = current.split("-").map(Number);
  const period = monthKey(new Date(year, month - 2, 1));
  const categoryIds = new Set(data.categories
    .filter((category) => !category.deletedAt && /^subscriptions?$/.test(nameKey(category.name)))
    .map((category) => category.id));
  if (!categoryIds.size) return { period, expenseCount: 0, items: [] };
  const isSubscription = (entry: Transaction | RecurringRule) =>
    entry.categoryId !== undefined && categoryIds.has(entry.categoryId);
  const payees = new Map(data.payees.map((payee) => [payee.id, payee.name]));
  const rules = data.recurringRules.filter((rule) =>
    rule.active && !rule.deletedAt && rule.transactionType === "expense" && (!rule.endDate || rule.endDate.slice(0, 7) >= period)
  );
  const charges = data.transactions
    .filter((tx) => !tx.deletedAt && tx.type === "expense" && tx.date.startsWith(period + "-"))
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

  const dismissed = new Set(data.subscriptionDismissals);
  const additions = new Map<string, SuggestedSubscription>();
  const matched = new Set<string>();
  const prices = new Map<string, Transaction | null>();
  let expenseCount = 0;
  for (const charge of charges) {
    const name = cleanName(payees.get(charge.payeeId ?? "") || charge.notes);
    const key = nameKey(name);
    const notes = nameKey(charge.notes);
    const matches = rules.filter((rule) => matchesCharge(rule, charge, payees, key, notes));

    // A matching expense in any category is evidence against disabling a rule.
    for (const rule of matches) matched.add(rule.id);
    if (!isSubscription(charge)) continue;
    expenseCount++;
    if (!matches.length && !charge.recurringRuleId) {
      const group = JSON.stringify([charge.accountId, key || charge.id]);
      const id = `${period}:add:${charge.id}`;
      // Use the latest charge, but honor a dismissal even after a later import.
      if (!additions.has(group) || dismissed.has(id)) additions.set(group, { id, kind: "add", name, charge });
    } else if (matches.length === 1) {
      const rule = matches[0];
      // A split line is not the monthly total. Conflicting prices are ambiguous too.
      if (rule.allocationRules.length) continue;
      const previous = prices.get(rule.id);
      if (previous === undefined) prices.set(rule.id, charge);
      else if (previous && cents(previous.amount) !== cents(charge.amount)) prices.set(rule.id, null);
    }
  }

  const items: SubscriptionRecommendation[] = [...additions.values()];
  const currentIds = new Set(monthlySubscriptions(rules, current).items.map(({ rule }) => rule.id));
  for (const { rule, date } of monthlySubscriptions(rules, period).items) {
    if (!currentIds.has(rule.id)) continue;
    const charge = prices.get(rule.id);
    if (charge && cents(charge.amount) !== cents(rule.amount)) {
      items.push({ id: `${period}:price:${rule.id}`, kind: "price", rule, charge });
    } else if (isSubscription(rule) && !matched.has(rule.id)) {
      items.push({ id: `${period}:remove:${rule.id}`, kind: "remove", rule, date });
    }
  }

  return { period, expenseCount, items: items.filter((item) => !dismissed.has(item.id)) };
}
