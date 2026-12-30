import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Dashboard } from "../src/components/Dashboard";
import { RecurringScreen } from "../src/components/RecurringScreen";
import { createEmptyData } from "../src/shared/seed";
import { subscriptionRecommendations } from "../src/shared/subscriptions";
import type { RecurringRule, Transaction } from "../src/shared/types";

const rule: RecurringRule = {
  id: "music", name: "Music plan", payeeId: "merchant", accountId: "card", transactionType: "expense",
  startDate: "2024-01-31", frequency: "monthly", amount: 9.99, active: true, notes: "",
  allocationRules: [], categoryId: "sub", tags: [], updatedAt: "2024-01-01"
};
const charge: Transaction = {
  id: "payment", date: "2025-12-30", payeeId: "merchant", accountId: "card", type: "expense", amount: 11.99,
  categoryId: "sub", tags: [], notes: "Annual sale", taxRelevant: false, reviewed: true, reconciled: false, updatedAt: "2025-12-30"
};

const ledger = (transactions: Transaction[], recurringRules: RecurringRule[] = [rule]) => ({
  ...createEmptyData(),
  payees: [{ id: "merchant", name: "Studio" }],
  categories: [{ id: "sub", name: "Subscriptions", type: "expense" as const, color: "#fff", archived: false }],
  transactions,
  recurringRules
});
const review = (transactions: Transaction[], rules?: RecurringRule[]) =>
  subscriptionRecommendations(ledger(transactions, rules), "2026-01").items;

describe("Subscription recommendations", () => {
  it("uses the last full calendar month across a year boundary and only live expenses in the subscription category", () => {
    const data = ledger([
      charge,
      { ...charge, id: "income", type: "income", payeeId: undefined },
      { ...charge, id: "deleted", accountId: "other", deletedAt: "2025-12-31" },
      { ...charge, id: "older", date: "2025-11-30", accountId: "other" },
      { ...charge, id: "current", date: "2026-01-01", accountId: "other" },
      { ...charge, id: "refund", type: "refund", accountId: "other" },
      { ...charge, id: "uncategorized", categoryId: undefined, accountId: "other" }
    ], []);
    expect(subscriptionRecommendations(data, "2026-01")).toEqual({
      period: "2025-12",
      expenseCount: 1,
      items: [{ kind: "add", id: "2025-12:add:payment", name: "Studio", charge }]
    });
  });

  it("recognizes singular category names regardless of case or surrounding whitespace and ignores tags alone", () => {
    const data = ledger([charge], []);
    data.categories[0].name = "  SUBSCRIPTION ";
    expect(subscriptionRecommendations(data, "2026-01").items).toMatchObject([{ kind: "add", charge }]);
    data.tags = [{ id: "tag", name: "Subscription" }];
    const tagOnly = { ...charge, categoryId: undefined, tags: ["tag"] };
    const tagOnlyRule = { ...rule, categoryId: undefined, tags: ["tag"] };
    const suggestions = (transactions: Transaction[], recurringRules: RecurringRule[]) =>
      subscriptionRecommendations({ ...data, transactions, recurringRules }, "2026-01").items;
    expect(suggestions([tagOnly], [])).toEqual([]);
    expect(suggestions([tagOnly], [rule])).toEqual([]);
    expect(suggestions([], [tagOnlyRule])).toEqual([]);
  });

  it("distinguishes matching expenses from an empty month when no recommendations are pending", () => {
    const render = (transactions: Transaction[]) => {
      const data = ledger(transactions, [{ ...rule, amount: charge.amount }]);
      const review = subscriptionRecommendations(data, "2026-01");
      return renderToStaticMarkup(<RecurringScreen data={data} mutate={vi.fn()} review={review} />);
    };
    expect(render([charge])).toContain("Found 1 subscription expense. No recommendations to review.");
    expect(render([{ ...charge, categoryId: undefined }])).toContain("No subscription expenses found.");
  });

  it("deduplicates a merchant per account and keeps the most recent subscription charge", () => {
    const earlier = { ...charge, id: "early", date: "2025-12-01" };
    const other = { ...charge, id: "other", accountId: "another" };
    expect(review([earlier, other, charge], [])).toMatchObject([
      { kind: "add", charge: other }, { kind: "add", charge }
    ]);
    expect(review([other])).toMatchObject([{ kind: "add", charge: other }, { kind: "remove", rule }]);
    const dismissed = review([earlier], [])[0].id;
    const data = { ...ledger([earlier, charge, other], []), subscriptionDismissals: [dismissed] };
    expect(subscriptionRecommendations(data, "2026-01").items).toMatchObject([{ kind: "add", charge: other }]);
  });

  it("keeps matching notes-only imports after renaming a suggested rule", () => {
    const expense = { ...charge, payeeId: undefined, notes: "Cloud Storage" };
    const renamed = { ...rule, payeeId: undefined, notes: expense.notes, name: "Family backup", amount: expense.amount };
    expect(review([expense], [renamed])).toEqual([]);
  });

  it("recognizes payee links, legacy names and explicit transaction links independently of price", () => {
    expect(review([charge])).toEqual([{ kind: "price", id: "2025-12:price:music", rule, charge }]);
    expect(review([{ ...charge, amount: 9.9900001 }])).toEqual([]);
    expect(review([charge], [{ ...rule, payeeId: undefined, name: "studio" }])).toMatchObject([{ kind: "price" }]);
    expect(review([{ ...charge, payeeId: undefined, notes: "Music   Plan" }])).toMatchObject([{ kind: "price" }]);
    expect(review([{ ...charge, payeeId: undefined, recurringRuleId: rule.id, notes: "" }])).toMatchObject([{ kind: "price" }]);
    expect(review([{ ...charge, payeeId: undefined, notes: "Cloud storage" }], [])).toMatchObject([{ name: "Cloud storage" }]);
  });

  it("uses expenses outside the category to prevent false removals and avoids ambiguous or partial price updates", () => {
    expect(review([{ ...charge, categoryId: undefined }])).toEqual([]);
    expect(review([charge, { ...charge, id: "second", amount: 22 }])).toEqual([]);
    const split = { ...rule, accountId: undefined, allocationRules: [
      { id: "line", destinationAccountId: "card", allocationType: "percentage" as const, allocationValue: 50 }
    ] };
    expect(review([charge], [split])).toEqual([]);
    expect(review([charge], [rule, { ...rule, id: "duplicate" }])).toEqual([]);
  });

  it("only suggests removing monthly rules in the subscription category due in both months", () => {
    const variations: Partial<RecurringRule>[] = [
      { active: false }, { categoryId: undefined }, { frequency: "yearly" }, { transactionType: "income" },
      { startDate: "2026-01-10" }, { endDate: "2026-01-15" }, { deletedAt: "2025-12-31" }
    ];
    const rules = variations.map((variation, i) => ({ ...rule, id: String(i), ...variation }));
    expect(review([{ ...charge, type: "refund" }, { ...charge, deletedAt: "2025-12-31" }], [...rules, rule])).toEqual([
      { kind: "remove", id: "2025-12:remove:music", rule, date: "2025-12-31" }
    ]);
    expect(review([charge], [{ ...rule, frequency: "yearly" }])).toEqual([]);
    expect(review([charge], [{ ...rule, startDate: "2026-01-10" }])).toEqual([]);
  });

  it("offers deletion separately for active rules, disabled rules and possible removals", () => {
    const data = ledger([], [rule, { ...rule, id: "old", active: false }]);
    const review = subscriptionRecommendations(data, "2026-01");
    const html = renderToStaticMarkup(<RecurringScreen data={data} mutate={vi.fn()} review={review} />);
    const [suggestions, table] = html.split("<table");
    expect(suggestions).toContain('aria-label="Delete rule"');
    expect(suggestions).toContain('aria-label="Disable rule"');
    expect(table.match(/aria-label="Delete rule"/g)).toHaveLength(2);
    expect(table.match(/aria-label="Disable rule"/g)).toHaveLength(1);
    expect(table.match(/aria-label="Enable rule"/g)).toHaveLength(1);
  });

  it("shares the undismissed count with the dashboard and allows each suggestion to recur next month", () => {
    const data = ledger([charge, { ...charge, id: "new", accountId: "second" }], [
      rule, { ...rule, id: "cloud", name: "Cloud", payeeId: undefined }
    ]);
    const all = subscriptionRecommendations(data, "2026-01");
    const dashboard = (review: typeof all) =>
      renderToStaticMarkup(<Dashboard data={data} period="2026-01" review={review} navigate={vi.fn()} />);
    expect(dashboard(all)).toContain("3 recommendations to review");
    const html = renderToStaticMarkup(<RecurringScreen data={data} mutate={vi.fn()} review={all} />);
    for (const label of ["December 2025", "Suggested addition", "Price change", "Possible removal", "Dismiss", "Keep"]) {
      expect(html).toContain(label);
    }
    data.subscriptionDismissals = all.items.slice(0, 2).map((item) => item.id);
    expect(dashboard(subscriptionRecommendations(data, "2026-01"))).toContain("1 recommendation to review");
    data.subscriptionDismissals.push(all.items[2].id);
    expect(dashboard(subscriptionRecommendations(data, "2026-01"))).not.toContain("recommendation");
    data.transactions = data.transactions.map((tx) => ({ ...tx, date: "2026-01-30" }));
    expect(subscriptionRecommendations(data, "2026-02").items).toHaveLength(3);
  });
});
