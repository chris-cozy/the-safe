import { describe, expect, it } from "vitest";
import type { AppData, RecurringRule } from "../src/shared/types";
import {
  allocateRecurringAmount,
  budgetPerformance,
  calculateAccountBalance,
  calculateNetWorth,
  calculateSavingsRate,
  calculateSplitAllocations,
  dashboardSummary,
  dataHistoryMonths,
  monthlyAccountBalanceChanges,
  monthlyAccountComparison,
  monthlyCategoryComparison,
  monthlyIncome,
  monthlySpending,
  nextTaxFilingDeadline,
  throughMonth
} from "../src/shared/finance";
import { findDuplicateTransactions } from "../src/shared/csv";

const baseData = (): AppData => ({
  version: 1,
  payees: [],
  accounts: [
    { id: "a", name: "Checking", type: "Personal Spending", startingBalance: 100, createdAt: "2026-06-01T00:00:00.000Z", archived: false, notes: "" },
    { id: "b", name: "Savings", type: "Savings", startingBalance: 50, createdAt: "2026-06-01T00:00:00.000Z", archived: false, notes: "" }
  ],
  categories: [
    { id: "income", name: "Salary", type: "income", color: "#34d399", archived: false },
    { id: "food", name: "Food", type: "expense", color: "#f59e0b", archived: false },
    { id: "tax", name: "Taxes", type: "tax", color: "#fbbf24", archived: false }
  ],
  tags: [],
  transactions: [
    {
      id: "income-1",
      date: "2026-06-05",
      type: "income",
      accountId: "a",
      amount: 1000,
      categoryId: "income",
      tags: [],
      notes: "Paycheck",
      taxRelevant: true,
      reviewed: true,
      reconciled: false,
      createdAt: "2026-06-05T00:00:00.000Z",
      updatedAt: "2026-06-05T00:00:00.000Z"
    },
    {
      id: "expense-1",
      date: "2026-06-06",
      type: "expense",
      accountId: "a",
      amount: 200,
      categoryId: "food",
      tags: [],
      notes: "Groceries",
      taxRelevant: false,
      reviewed: true,
      reconciled: false,
      createdAt: "2026-06-06T00:00:00.000Z",
      updatedAt: "2026-06-06T00:00:00.000Z"
    },
    {
      id: "refund-1",
      date: "2026-06-07",
      type: "refund",
      accountId: "a",
      amount: 30,
      categoryId: "food",
      tags: [],
      notes: "Refund",
      taxRelevant: false,
      reviewed: true,
      reconciled: false,
      createdAt: "2026-06-07T00:00:00.000Z",
      updatedAt: "2026-06-07T00:00:00.000Z"
    },
    {
      id: "adjustment-1",
      date: "2026-06-08",
      type: "adjustment",
      accountId: "a",
      amount: -10,
      categoryId: "food",
      tags: [],
      notes: "Correction",
      taxRelevant: false,
      reviewed: true,
      reconciled: false,
      createdAt: "2026-06-08T00:00:00.000Z",
      updatedAt: "2026-06-08T00:00:00.000Z"
    },
    {
      id: "investment-1",
      date: "2026-06-09",
      type: "investment_contribution",
      accountId: "b",
      amount: 500,
      categoryId: "income",
      tags: [],
      notes: "Contribution",
      taxRelevant: false,
      reviewed: true,
      reconciled: false,
      createdAt: "2026-06-09T00:00:00.000Z",
      updatedAt: "2026-06-09T00:00:00.000Z"
    }
  ],
  transfers: [
    {
      id: "transfer-1",
      date: "2026-06-10",
      sourceAccountId: "a",
      destinationAccountId: "b",
      amount: 100,
      notes: "Move to savings",
      tags: [],
      status: "posted",
      createdAt: "2026-06-10T00:00:00.000Z",
      updatedAt: "2026-06-10T00:00:00.000Z"
    }
  ],
  budgets: [{ id: "budget-food", scope: "category", categoryId: "food", period: "2026-06", amount: 250, notes: "", active: true }],
  recurringRules: [],
  reconciliationRecords: [],
  monthlyReviews: [],
  settings: {
    accent: "teal",
    localDataNoticeDismissed: false,
    backupLocation: "Manual download",
    passwordProtectionPlaceholder: false,
    encryptionPlaceholder: false
  },
  updatedAt: "2026-06-10T00:00:00.000Z"
});

describe("financial calculations", () => {
  it("calculates balances with income, expenses, refunds, adjustments, investments, and transfers", () => {
    const data = baseData();

    expect(calculateAccountBalance(data.accounts[0], data.transactions, data.transfers)).toBe(820);
    expect(calculateAccountBalance(data.accounts[1], data.transactions, data.transfers)).toBe(650);
    expect(calculateNetWorth(data)).toBe(1470);
  });

  it("excludes transfers from income, spending, and savings-rate calculations", () => {
    const data = baseData();

    expect(monthlyIncome(data.transactions, "2026-06")).toBe(1000);
    expect(monthlySpending(data.transactions, "2026-06")).toBe(200);
    expect(calculateSavingsRate(data.transactions, "2026-06")).toBe(80);
    expect(dashboardSummary(data, "2026-06").monthlySpending).toBe(200);
  });

  it("uses the prior closing balance even for the first visible month", () => {
    const data = baseData();
    data.transactions.push(
      { ...data.transactions[0], id: "prior", date: "2026-05-31", amount: 1250 },
      { ...data.transactions[1], id: "future", date: "2026-07-01", amount: 240 }
    );
    const [row] = monthlyAccountBalanceChanges(data, 1, new Date(2026, 5, 30));
    expect(row).toEqual({
      month: "2026-06",
      label: "June 2026",
      compactLabel: "Jun 2026",
      accountTotals: { a: 720, b: 600 },
      total: 1320
    });
    const before = throughMonth(data, "2026-05");
    const after = throughMonth(data, "2026-06");
    for (const account of data.accounts) {
      const opening = calculateAccountBalance(account, before.transactions, before.transfers);
      const closing = calculateAccountBalance(account, after.transactions, after.transfers);
      expect(row.accountTotals[account.id]).toBe(closing - opening);
    }
    expect(row.total).toBe(calculateNetWorth(after) - calculateNetWorth(before));
  });

  it("cancels internal transfers through archived accounts and fills empty months across a year boundary", () => {
    const data = baseData();
    data.accounts[1].archived = true;
    data.transactions = [];
    const [transfer] = data.transfers;
    data.transfers = [
      { ...transfer, date: "2026-12-31", amount: 20.15 },
      { ...transfer, id: "return", date: "2027-02-01", sourceAccountId: "b", destinationAccountId: "a", amount: 8.35, status: "reconciled" }
    ];
    const rows = monthlyAccountBalanceChanges(data, 3, new Date(2027, 1, 28));
    expect(rows.map((row) => row.month)).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect(rows.map((row) => row.accountTotals)).toEqual([{ a: -20.15, b: 20.15 }, { a: 0, b: 0 }, { a: 8.35, b: -8.35 }]);
    expect(rows.map((row) => row.total)).toEqual([0, 0, 0]);
  });

  it("handles signed cent amounts and ignores deleted transactions and transfers", () => {
    const data = baseData();
    const deletedAt = "2026-06-20T00:00:00Z";
    const adjustment = data.transactions[3];
    data.transactions = [
      { ...adjustment, amount: 0.1 },
      { ...adjustment, id: "increase", amount: 0.2 },
      { ...adjustment, id: "decrease", accountId: "b", amount: -0.31 },
      { ...data.transactions[0], deletedAt }
    ];
    data.transfers[0].deletedAt = deletedAt;
    const [row] = monthlyAccountBalanceChanges(data, 1, new Date(2026, 5, 30));
    expect(row.accountTotals).toEqual({ a: 0.3, b: -0.31 });
    expect(row.total).toBe(-0.01);
  });

  it("counts only expense transactions against budgets", () => {
    const data = baseData();
    const [foodBudget] = budgetPerformance(data, "2026-06");

    expect(foodBudget.actual).toBe(200);
    expect(foodBudget.remaining).toBe(50);
    expect(foodBudget.overBudget).toBe(false);
  });

  it("tracks account-scoped budgets across all expense categories in the account", () => {
    const data = baseData();
    data.budgets.push({ id: "budget-checking", scope: "account", accountId: "a", period: "2026-06", amount: 300, notes: "", active: true });

    const checkingBudget = budgetPerformance(data, "2026-06").find((item) => item.budget.id === "budget-checking");

    expect(checkingBudget?.account?.name).toBe("Checking");
    expect(checkingBudget?.actual).toBe(200);
    expect(checkingBudget?.remaining).toBe(100);
    expect(checkingBudget?.overBudget).toBe(false);
  });

  it("compares selected category spending across stable zero-filled months", () => {
    const data = baseData();
    data.transactions.push(
      {
        id: "may-food",
        date: "2026-05-04",
        type: "expense",
        accountId: "a",
        amount: 40,
        categoryId: "food",
        tags: [],
        notes: "May groceries",
        taxRelevant: false,
        reviewed: true,
        reconciled: false,
        createdAt: "2026-05-04T00:00:00.000Z",
        updatedAt: "2026-05-04T00:00:00.000Z"
      },
      {
        id: "april-tax",
        date: "2026-04-15",
        type: "expense",
        accountId: "a",
        amount: 70,
        categoryId: "tax",
        tags: [],
        notes: "Tax prep",
        taxRelevant: true,
        reviewed: true,
        reconciled: false,
        createdAt: "2026-04-15T00:00:00.000Z",
        updatedAt: "2026-04-15T00:00:00.000Z"
      },
      {
        id: "may-refund",
        date: "2026-05-05",
        type: "refund",
        accountId: "a",
        amount: 10,
        categoryId: "food",
        tags: [],
        notes: "May refund",
        taxRelevant: false,
        reviewed: true,
        reconciled: false,
        createdAt: "2026-05-05T00:00:00.000Z",
        updatedAt: "2026-05-05T00:00:00.000Z"
      },
      {
        id: "may-income-tax-category",
        date: "2026-05-06",
        type: "income",
        accountId: "a",
        amount: 100,
        categoryId: "tax",
        tags: [],
        notes: "Tax category income",
        taxRelevant: true,
        reviewed: true,
        reconciled: false,
        createdAt: "2026-05-06T00:00:00.000Z",
        updatedAt: "2026-05-06T00:00:00.000Z"
      }
    );

    const rows = monthlyCategoryComparison(data, ["food", "tax"], 3, new Date("2026-06-15T00:00:00"));

    expect(rows.map((row) => row.month)).toEqual(["2026-04", "2026-05", "2026-06"]);
    expect(rows.map((row) => row.compactLabel)).toEqual(["Apr 2026", "May 2026", "Jun 2026"]);
    expect(rows[0].categoryTotals).toEqual({ food: 0, tax: 70 });
    expect(rows[1].categoryTotals).toEqual({ food: 40, tax: 0 });
    expect(rows[2].categoryTotals).toEqual({ food: 200, tax: 0 });
    expect(rows.map((row) => row.total)).toEqual([70, 40, 200]);
  });

  it("compares selected account spending and counts all available history months", () => {
    const data = baseData();
    data.transactions.push(
      {
        id: "april-checking",
        date: "2026-04-10",
        type: "expense",
        accountId: "a",
        amount: 60,
        categoryId: "food",
        tags: [],
        notes: "April groceries",
        taxRelevant: false,
        reviewed: true,
        reconciled: false,
        createdAt: "2026-04-10T00:00:00.000Z",
        updatedAt: "2026-04-10T00:00:00.000Z"
      },
      {
        id: "may-savings",
        date: "2026-05-10",
        type: "expense",
        accountId: "b",
        amount: 80,
        categoryId: "tax",
        tags: [],
        notes: "May tax",
        taxRelevant: true,
        reviewed: true,
        reconciled: false,
        createdAt: "2026-05-10T00:00:00.000Z",
        updatedAt: "2026-05-10T00:00:00.000Z"
      },
      {
        id: "may-transfer",
        date: "2026-05-11",
        type: "transfer",
        accountId: "b",
        amount: 500,
        categoryId: "tax",
        tags: [],
        notes: "Ignored transfer",
        taxRelevant: false,
        reviewed: true,
        reconciled: false,
        createdAt: "2026-05-11T00:00:00.000Z",
        updatedAt: "2026-05-11T00:00:00.000Z"
      }
    );

    const rows = monthlyAccountComparison(data, ["a", "b"], 3, new Date("2026-06-15T00:00:00"));

    expect(rows.map((row) => row.month)).toEqual(["2026-04", "2026-05", "2026-06"]);
    expect(rows[0].accountTotals).toEqual({ a: 60, b: 0 });
    expect(rows[1].accountTotals).toEqual({ a: 0, b: 80 });
    expect(rows[2].accountTotals).toEqual({ a: 200, b: 0 });
    expect(rows.map((row) => row.total)).toEqual([60, 80, 200]);
    expect(dataHistoryMonths(data, new Date("2026-06-15T00:00:00"))).toBe(3);
  });

  it("splits recurring allocations by percentage without losing cents", () => {
    const rule: RecurringRule = {
      id: "rule",
      name: "Paycheck",
      transactionType: "income",
      amount: 1000,
      frequency: "bi-weekly",
      startDate: "2026-06-12",
      accountId: "a",
      allocationRules: [
        { id: "one", destinationAccountId: "a", allocationType: "percentage", allocationValue: 40 },
        { id: "two", destinationAccountId: "b", allocationType: "percentage", allocationValue: 40 },
        { id: "three", destinationAccountId: "c", allocationType: "percentage", allocationValue: 20 }
      ],
      categoryId: "income",
      tags: [],
      notes: "",
      active: true,
      createdAt: "2026-06-01T00:00:00.000Z",
      updatedAt: "2026-06-01T00:00:00.000Z"
    };

    expect(allocateRecurringAmount(rule).map((item) => item.amount)).toEqual([400, 400, 200]);
  });

  it("splits one-off deposits by percentage and assigns rounding to the final line", () => {
    const result = calculateSplitAllocations(10.01, [
      { destinationAccountId: "a", allocationType: "percentage", allocationValue: 50 },
      { destinationAccountId: "b", allocationType: "percentage", allocationValue: 50 }
    ]);

    expect(result.isBalanced).toBe(true);
    expect(result.lines.map((item) => item.amount)).toEqual([5.01, 5]);
    expect(result.remainder).toBe(0);
  });

  it("marks one-off deposit allocations unbalanced when they do not total the deposit", () => {
    const result = calculateSplitAllocations(1000, [
      { destinationAccountId: "a", allocationType: "percentage", allocationValue: 40 },
      { destinationAccountId: "b", allocationType: "percentage", allocationValue: 40 }
    ]);

    expect(result.isBalanced).toBe(false);
    expect(result.totalAllocated).toBe(800);
    expect(result.remainder).toBe(200);
  });

  it("finds the next federal filing deadline reminder", () => {
    expect(nextTaxFilingDeadline(new Date("2026-06-24T12:00:00")).date).toBe("2027-04-15");
    expect(nextTaxFilingDeadline(new Date("2022-04-15T12:00:00")).date).toBe("2022-04-18");
  });
});

describe("csv duplicate detection", () => {
  it("detects imported transactions with the same normalized signature", () => {
    const existing = baseData().transactions;
    const incoming = [
      { date: "2026-06-06", accountId: "a", amount: 200, type: "expense" as const, notes: "groceries" },
      { date: "2026-06-11", accountId: "a", amount: 25, type: "expense" as const, notes: "Coffee" }
    ];

    expect(findDuplicateTransactions(incoming, existing)).toEqual([true, false]);
  });

  it("uses import source and external id when present", () => {
    const existing = [
      {
        date: "2026-06-06",
        accountId: "a",
        amount: 43.94,
        type: "expense" as const,
        notes: "Walmart",
        importSource: "notion:bills",
        externalId: "notion-v1:bills:2026-06-06:walmart:43.94:001"
      }
    ];
    const incoming = [
      {
        date: "2026-06-06",
        accountId: "a",
        amount: 43.94,
        type: "expense" as const,
        notes: "Walmart",
        importSource: "notion:bills",
        externalId: "notion-v1:bills:2026-06-06:walmart:43.94:001"
      },
      {
        date: "2026-06-06",
        accountId: "a",
        amount: 43.94,
        type: "expense" as const,
        notes: "Walmart",
        importSource: "notion:bills",
        externalId: "notion-v1:bills:2026-06-06:walmart:43.94:002"
      }
    ];

    expect(findDuplicateTransactions(incoming, existing)).toEqual([true, false]);
  });
});
