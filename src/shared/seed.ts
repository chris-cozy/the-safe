import type { AppData } from "./types";
import { monthKey } from "./finance";

const nowIso = () => new Date().toISOString();

const isoDateWithOffset = (offsetDays: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};

export const createSeedData = (): AppData => {
  const period = monthKey(new Date());
  const createdAt = nowIso();

  return {
    version: 1,
    payees: [],
    accounts: [
      { id: "acc_bills", name: "Bills", type: "Bills", startingBalance: 1200, createdAt, archived: false, notes: "Mortgage, utilities, and required monthly payments." },
      { id: "acc_personal", name: "Personal Spending", type: "Personal Spending", startingBalance: 450, createdAt, archived: false, notes: "Daily discretionary spending." },
      { id: "acc_emergency", name: "Emergency Fund", type: "Emergency Fund", startingBalance: 8000, createdAt, archived: false, notes: "Three to six months of essentials." },
      { id: "acc_savings", name: "Savings", type: "Savings", startingBalance: 12500, createdAt, archived: false, notes: "Short-term goals and sinking funds." },
      { id: "acc_investments", name: "Investments", type: "Investments", startingBalance: 22000, createdAt, archived: false, notes: "Long-term contributions and brokerage balance." }
    ],
    categories: [
      { id: "cat_salary", name: "Salary", type: "income", color: "#34d399", icon: "briefcase", archived: false },
      { id: "cat_groceries", name: "Groceries", type: "expense", color: "#22d3ee", icon: "cart", archived: false },
      { id: "cat_restaurants", name: "Restaurants", type: "expense", color: "#f472b6", icon: "utensils", archived: false },
      { id: "cat_technology", name: "Technology", type: "expense", color: "#60a5fa", icon: "cpu", archived: false },
      { id: "cat_subscriptions", name: "Subscriptions", type: "expense", color: "#a78bfa", icon: "repeat", archived: false },
      { id: "cat_bills", name: "Bills", type: "expense", color: "#f59e0b", icon: "receipt", archived: false },
      { id: "cat_transportation", name: "Transportation", type: "expense", color: "#2dd4bf", icon: "car", archived: false },
      { id: "cat_entertainment", name: "Entertainment", type: "expense", color: "#fb7185", icon: "ticket", archived: false },
      { id: "cat_savings", name: "Savings", type: "transfer", color: "#10b981", icon: "vault", archived: false },
      { id: "cat_investments", name: "Investments", type: "general", color: "#38bdf8", icon: "chart", archived: false },
      { id: "cat_healthcare", name: "Healthcare", type: "expense", color: "#f43f5e", icon: "heart", archived: false },
      { id: "cat_taxes", name: "Taxes", type: "tax", color: "#fbbf24", icon: "file", archived: false },
      { id: "cat_misc", name: "Miscellaneous", type: "general", color: "#94a3b8", icon: "box", archived: false }
    ],
    tags: [
      { id: "tag_tax", name: "Tax relevant", color: "#fbbf24" },
      { id: "tag_reimbursable", name: "Reimbursable", color: "#60a5fa" },
      { id: "tag_work", name: "Work-related", color: "#a78bfa" },
      { id: "tag_one_time", name: "One-time purchase", color: "#fb7185" },
      { id: "tag_subscription", name: "Subscription", color: "#f472b6" },
      { id: "tag_vacation", name: "Vacation", color: "#22d3ee" },
      { id: "tag_emergency", name: "Emergency", color: "#ef4444" },
      { id: "tag_shared", name: "Shared expense", color: "#34d399" }
    ],
    transactions: [
      {
        id: "txn_paycheck_current",
        date: isoDateWithOffset(-5),
        type: "income",
        accountId: "acc_personal",
        amount: 3200,
        categoryId: "cat_salary",
        tags: [],
        notes: "Bi-weekly paycheck",
        taxRelevant: true,
        reviewed: true,
        reconciled: false,
        recurringRuleId: "rec_paycheck",
        incomeSource: "Primary Job",
        createdAt,
        updatedAt: createdAt
      },
      {
        id: "txn_grocery_run",
        date: isoDateWithOffset(-4),
        type: "expense",
        accountId: "acc_personal",
        amount: 143.82,
        categoryId: "cat_groceries",
        tags: [],
        notes: "Grocery run",
        taxRelevant: false,
        reviewed: true,
        reconciled: false,
        createdAt,
        updatedAt: createdAt
      },
      {
        id: "txn_restaurant",
        date: isoDateWithOffset(-3),
        type: "expense",
        accountId: "acc_personal",
        amount: 48.2,
        categoryId: "cat_restaurants",
        tags: ["tag_shared"],
        notes: "Dinner with friends",
        taxRelevant: false,
        reviewed: false,
        reconciled: false,
        createdAt,
        updatedAt: createdAt
      },
      {
        id: "txn_subscription",
        date: isoDateWithOffset(-8),
        type: "expense",
        accountId: "acc_bills",
        amount: 19.99,
        categoryId: "cat_subscriptions",
        tags: ["tag_subscription"],
        notes: "Cloud storage subscription",
        taxRelevant: false,
        reviewed: true,
        reconciled: false,
        createdAt,
        updatedAt: createdAt
      },
      {
        id: "txn_tax_payment",
        date: isoDateWithOffset(-10),
        type: "expense",
        accountId: "acc_bills",
        amount: 425,
        categoryId: "cat_taxes",
        tags: ["tag_tax"],
        notes: "Quarterly estimated tax payment",
        taxRelevant: true,
        reviewed: true,
        reconciled: true,
        createdAt,
        updatedAt: createdAt
      },
      {
        id: "txn_investment",
        date: isoDateWithOffset(-2),
        type: "investment_contribution",
        accountId: "acc_investments",
        amount: 500,
        categoryId: "cat_investments",
        tags: [],
        notes: "Monthly index fund contribution",
        taxRelevant: false,
        reviewed: true,
        reconciled: false,
        createdAt,
        updatedAt: createdAt
      },
      {
        id: "txn_refund",
        date: isoDateWithOffset(-1),
        type: "refund",
        accountId: "acc_personal",
        amount: 29.5,
        categoryId: "cat_misc",
        tags: [],
        notes: "Returned accessory refund",
        taxRelevant: false,
        reviewed: false,
        reconciled: false,
        createdAt,
        updatedAt: createdAt
      }
    ],
    transfers: [
      {
        id: "trn_seed_savings",
        date: isoDateWithOffset(-5),
        sourceAccountId: "acc_personal",
        destinationAccountId: "acc_savings",
        amount: 1280,
        notes: "Paycheck allocation to savings",
        tags: [],
        status: "posted",
        createdAt,
        updatedAt: createdAt
      },
      {
        id: "trn_seed_bills",
        date: isoDateWithOffset(-5),
        sourceAccountId: "acc_personal",
        destinationAccountId: "acc_bills",
        amount: 640,
        notes: "Paycheck allocation to bills",
        tags: [],
        status: "posted",
        createdAt,
        updatedAt: createdAt
      }
    ],
    budgetPlans: [{ id: "plan_standard", name: "Standard" }],
    budgetAssignments: [{ planId: "plan_standard", kind: "default", period }],
    budgets: [
      { id: "bdg_groceries", scope: "category", categoryId: "cat_groceries", planId: "plan_standard", amount: 600, notes: "Includes household staples.", active: true },
      { id: "bdg_restaurants", scope: "category", categoryId: "cat_restaurants", planId: "plan_standard", amount: 250, notes: "Dining and coffee.", active: true },
      { id: "bdg_subscriptions", scope: "category", categoryId: "cat_subscriptions", planId: "plan_standard", amount: 100, notes: "Recurring digital services.", active: true },
      { id: "bdg_technology", scope: "category", categoryId: "cat_technology", planId: "plan_standard", amount: 150, notes: "Hardware and apps.", active: true },
      { id: "bdg_bills", scope: "category", categoryId: "cat_bills", planId: "plan_standard", amount: 1800, notes: "Required monthly bills.", active: true }
    ],
    recurringRules: [
      {
        id: "rec_paycheck",
        name: "Bi-weekly paycheck split",
        transactionType: "income",
        amount: 3200,
        frequency: "bi-weekly",
        startDate: isoDateWithOffset(9),
        accountId: "acc_personal",
        allocationRules: [
          { id: "alloc_paycheck_savings", recurringRuleId: "rec_paycheck", destinationAccountId: "acc_savings", allocationType: "percentage", allocationValue: 40 },
          { id: "alloc_paycheck_personal", recurringRuleId: "rec_paycheck", destinationAccountId: "acc_personal", allocationType: "percentage", allocationValue: 40 },
          { id: "alloc_paycheck_bills", recurringRuleId: "rec_paycheck", destinationAccountId: "acc_bills", allocationType: "percentage", allocationValue: 20 }
        ],
        categoryId: "cat_salary",
        tags: [],
        notes: "Preserves prior generated entries when future amount changes.",
        active: true,
        createdAt,
        updatedAt: createdAt
      },
      {
        id: "rec_subscription",
        name: "Cloud storage subscription",
        transactionType: "expense",
        amount: 19.99,
        frequency: "monthly",
        startDate: isoDateWithOffset(22),
        accountId: "acc_bills",
        allocationRules: [],
        categoryId: "cat_subscriptions",
        tags: ["tag_subscription"],
        notes: "Monthly subscription reminder.",
        active: true,
        createdAt,
        updatedAt: createdAt
      }
    ],
    reconciliationRecords: [
      {
        id: "recn_bills_current",
        accountId: "acc_bills",
        month: period,
        startingBalance: 1200,
        calculatedEndingBalance: 1395.01,
        actualEndingBalance: 1395.01,
        difference: 0,
        status: "balanced",
        notes: "Seed reconciliation sample.",
        createdAt,
        updatedAt: createdAt
      }
    ],
    monthlyReviews: [],
    settings: {
      accent: "teal",
      localDataNoticeDismissed: false,
      backupLocation: "Manual download",
      passwordProtectionPlaceholder: false,
      encryptionPlaceholder: false
    },
    updatedAt: createdAt
  };
};

export const createEmptyData = (): AppData => {
  const createdAt = nowIso();

  return {
    version: 1,
    payees: [],
    accounts: [],
    categories: [],
    tags: [],
    transactions: [],
    transfers: [],
    budgetPlans: [],
    budgetAssignments: [],
    budgets: [],
    recurringRules: [],
    recurringRuleVersions: [],
    reconciliationRecords: [],
    monthlyReviews: [],
    settings: {
      accent: "teal",
      localDataNoticeDismissed: false,
      backupLocation: "Manual download",
      passwordProtectionPlaceholder: false,
      encryptionPlaceholder: false
    },
    updatedAt: createdAt
  };
};
