import { describe, expect, it } from "vitest";
import { monthlySubscriptions, throughMonth, netWorthTimeline, calculateNetWorth } from "../src/shared/finance";
import { createSeedData } from "../src/shared/seed";
import { findDuplicateTransactions } from "../src/shared/csv";
import { nameKey, payeeInput, supportsPayee, withoutPayeePrefix } from "../src/shared/payees";
import { pageSizeFor, paginate } from "../src/shared/pagination";
import type { RecurringRule } from "../src/shared/types";

const monthly: RecurringRule = {
  id: "subscription",
  name: "Membership",
  transactionType: "expense",
  amount: 20.49,
  startDate: "2024-01-31",
  frequency: "monthly",
  notes: "",
  active: true,
  tags: [],
  updatedAt: "2024-01-31",
  allocationRules: [
    { id: "one", destinationAccountId: "a", allocationType: "percentage", allocationValue: 60 },
    { id: "two", destinationAccountId: "b", allocationType: "percentage", allocationValue: 40 }
  ]
};

describe("Overview", () => {
  it("counts each split subscription once, including earlier billing days, and sorts by day", () => {
    const rules = [monthly, { ...monthly, id: "early", startDate: "2024-01-02", amount: 10.21 }];
    const result = monthlySubscriptions(rules, "2024-02");
    expect(result.items.map((item) => item.date)).toEqual(["2024-02-02", "2024-02-29"]);
    expect(result.total).toBe(30.7);
    expect(monthlySubscriptions(rules, "2025-02").items[1].date).toBe("2025-02-28");
    expect(monthlySubscriptions(rules, "2025-03").items[1].date).toBe("2025-03-31");
  });

  it("excludes inactive, deleted, out-of-term, weekly and non-expense rules", () => {
    const rules: RecurringRule[] = [
      { ...monthly, active: false },
      { ...monthly, deletedAt: "2024-01-01" },
      { ...monthly, startDate: "2025-06-01" },
      { ...monthly, endDate: "2024-02-28" },
      { ...monthly, frequency: "weekly" },
      { ...monthly, transactionType: "income" }
    ];
    expect(monthlySubscriptions(rules, "2024-02")).toEqual({ items: [], total: 0 });
    expect(monthlySubscriptions([{ ...monthly, endDate: "2024-02-29" }], "2024-02").total).toBe(20.49);
  });

  it("calculates balances and charts through the selected month without changing the ledger", () => {
    const data = createSeedData();
    const old = throughMonth(data, "2001-02");
    expect(old.transactions).toHaveLength(0);
    expect(old.transfers).toHaveLength(0);
    const timeline = netWorthTimeline(data, 6, new Date(2001, 1, 1));
    expect(timeline[5]).toEqual({ month: "2001-02", netWorth: calculateNetWorth(old) });
    expect(data.transactions.length).toBeGreaterThan(0);
  });
});

describe("Ledger pages", () => {
  const rows = Array.from({ length: 105 }, (_, i) => i);
  it.each([10, 50, 100] as const)("shows %i per page without changing the input", (size) => {
    const page = paginate(rows, size, 2);
    expect(page.first).toBe(size + 1);
    expect(page.rows).toEqual(rows.slice(size, 2 * size));
    expect(rows).toHaveLength(105);
  });

  it("clamps the last page after deletes and handles empty and invalid preferences", () => {
    expect(paginate(rows.slice(0, 100), 10, 11)).toMatchObject({ page: 10, first: 91, end: 100 });
    expect(paginate([], 10, 1)).toMatchObject({ page: 1, first: 0, end: 0, pages: 1 });
    expect(pageSizeFor(25)).toBe(10);
    expect(pageSizeFor(100)).toBe(100);
  });
});

describe("Payee entry", () => {
  it("offers known names while allowing optional payees", () => {
    const data = createSeedData();
    data.payees = [{ id: "p", name: "Quick Trip" }];
    expect(nameKey(" Quick   Trip ")).toBe("quick trip");
    expect(payeeInput(data, "QUICK trip")).toEqual({ payeeId: "p" });
    expect(payeeInput(data, "New Store")).toEqual({ payeeName: "New Store" });
    expect(payeeInput(data, "  ")).toEqual({ payeeId: null });
    expect(supportsPayee("refund")).toBe(true);
    expect(supportsPayee("income")).toBe(false);
  });

  it("removes only an exact leading payee and keeps a non-empty description", () => {
    expect(withoutPayeePrefix(" Walmart Food", "Walmart")).toBe("Food");
    expect(withoutPayeePrefix("quick   trip - Gas", "Quick Trip")).toBe("Gas");
    expect(withoutPayeePrefix("Studio (A): Paint", "Studio (A)")).toBe("Paint");
    expect(withoutPayeePrefix("WalmartPlus", "Walmart")).toBe("WalmartPlus");
    expect(withoutPayeePrefix("At Walmart", "Walmart")).toBe("At Walmart");
    expect(withoutPayeePrefix("Walmart", "Walmart")).toBe("Walmart");
  });

  it("distinguishes CSV transactions by merchant and recognizes legacy descriptions", () => {
    const base = { date: "2026-12-01", type: "expense" as const, accountId: "a", amount: 20, notes: "Food" };
    const row = { ...base, payeeName: "Walmart" };
    expect(findDuplicateTransactions([row, { ...base, payeeName: "Other" }, { ...base, notes: "Walmart Food" }], [row])).toEqual([
      true,
      false,
      true
    ]);
    expect(findDuplicateTransactions([row], [{ ...base, notes: "Walmart Food" }])).toEqual([true]);
  });
});
