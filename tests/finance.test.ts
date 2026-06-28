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
  monthlyIncome,
  monthlySpending,
  nextTaxFilingDeadline
} from "../src/shared/finance";
import { findDuplicateTransactions } from "../src/shared/csv";

const baseData = (): AppData => ({
  version: 1,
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
  budgets: [{ id: "budget-food", categoryId: "food", period: "2026-06", amount: 250, notes: "", active: true }],
  recurringRules: [],
  reconciliationRecords: [],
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

  it("counts only expense transactions against budgets", () => {
    const data = baseData();
    const [foodBudget] = budgetPerformance(data, "2026-06");

    expect(foodBudget.actual).toBe(200);
    expect(foodBudget.remaining).toBe(50);
    expect(foodBudget.overBudget).toBe(false);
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
