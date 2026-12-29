import type {
  Account,
  AllocationType,
  AppData,
  BalanceSnapshot,
  BudgetAssignment,
  BudgetPerformance,
  DashboardSummary,
  RecurringPreviewItem,
  RecurringRule,
  Transaction,
  Transfer
} from "./types";

const cents = (value: number) => Math.round((Number(value) || 0) * 100);
const money = (valueInCents: number) => Number((valueInCents / 100).toFixed(2));

export const monthKey = (date: string | Date) => {
  const value = typeof date === "string" ? new Date(`${date}T00:00:00`) : date;
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}`;
};

export const todayIso = () => localIsoDate(new Date());

export const signedTransactionAmount = (transaction: Pick<Transaction, "type" | "amount">): number => {
  const amount = Math.abs(transaction.amount);
  if (transaction.type === "expense") return -amount;
  if (transaction.type === "adjustment") return transaction.amount;
  if (transaction.type === "transfer") return 0;
  return amount;
};

export const calculateAccountBalance = (account: Account, transactions: Transaction[], transfers: Transfer[]) => {
  let total = cents(account.startingBalance);

  for (const transaction of transactions) {
    if (transaction.accountId === account.id) {
      total += cents(signedTransactionAmount(transaction));
    }
  }

  for (const transfer of transfers) {
    if (transfer.sourceAccountId === account.id) total -= cents(transfer.amount);
    if (transfer.destinationAccountId === account.id) total += cents(transfer.amount);
  }

  return money(total);
};

export const calculateBalances = (data: AppData): BalanceSnapshot[] =>
  data.accounts.map((account) => ({
    accountId: account.id,
    accountName: account.name,
    type: account.type,
    archived: account.archived,
    balance: calculateAccountBalance(account, data.transactions, data.transfers)
  }));

export const calculateNetWorth = (data: AppData) =>
  money(cents(calculateBalances(data).filter((balance) => !balance.archived).reduce((sum, item) => sum + item.balance, 0)));

export const transactionsForMonth = (transactions: Transaction[], period: string) =>
  transactions.filter((transaction) => monthKey(transaction.date) === period);

export const monthlyIncome = (transactions: Transaction[], period: string) =>
  money(cents(transactionsForMonth(transactions, period).filter((item) => item.type === "income").reduce((sum, item) => sum + item.amount, 0)));

export const monthlySpending = (transactions: Transaction[], period: string) =>
  money(cents(transactionsForMonth(transactions, period).filter((item) => item.type === "expense").reduce((sum, item) => sum + Math.abs(item.amount), 0)));

export const monthlyRefunds = (transactions: Transaction[], period: string) =>
  money(cents(transactionsForMonth(transactions, period).filter((item) => item.type === "refund").reduce((sum, item) => sum + Math.abs(item.amount), 0)));

export const calculateSavingsRate = (transactions: Transaction[], period: string) => {
  const income = monthlyIncome(transactions, period);
  const spending = monthlySpending(transactions, period);
  if (income <= 0) return 0;
  return Number((((income - spending) / income) * 100).toFixed(1));
};

export const dashboardSummary = (data: AppData, period = monthKey(new Date())): DashboardSummary => {
  const balances = calculateBalances(data);
  const reconciledAccountIds = new Set(
    data.reconciliationRecords
      .filter((record) => record.month === period && record.status === "balanced")
      .map((record) => record.accountId)
  );

  return {
    netWorth: calculateNetWorth(data),
    monthlyIncome: monthlyIncome(data.transactions, period),
    monthlySpending: monthlySpending(data.transactions, period),
    monthlyRefunds: monthlyRefunds(data.transactions, period),
    savingsRate: calculateSavingsRate(data.transactions, period),
    unreconciledAccounts: data.accounts.filter((account) => !account.archived && !reconciledAccountIds.has(account.id)).length,
    balances
  };
};

export function budgetForMonth(data: AppData, period: string) {
  let currentDefault: BudgetAssignment | undefined;
  let override: BudgetAssignment | undefined;
  for (const assignment of data.budgetAssignments ?? []) {
    if (assignment.kind === "override") {
      if (assignment.period === period) override = assignment;
    } else if (assignment.period <= period && (!currentDefault || assignment.period > currentDefault.period)) {
      currentDefault = assignment;
    }
  }
  const assignment = override ?? currentDefault;
  const plan = data.budgetPlans?.find((item) => item.id === assignment?.planId);
  const defaultPlan = data.budgetPlans?.find((item) => item.id === currentDefault?.planId);
  return { plan, assignment, defaultPlan, currentDefault };
}

export const budgetPerformance = (data: AppData, period: string): BudgetPerformance[] => {
  const { plan } = budgetForMonth(data, period);
  return data.budgets
    .filter((budget) => budget.active && !budget.deletedAt && (plan ? budget.planId === plan.id : budget.period === period))
    .map((budget) => {
      const scope = budget.scope ?? (budget.accountId ? "account" : "category");
      const actual =
        scope === "account"
          ? monthlySpending(data.transactions.filter((transaction) => transaction.accountId === budget.accountId), period)
          : monthlySpending(data.transactions.filter((transaction) => transaction.categoryId === budget.categoryId), period);
      const remaining = money(cents(budget.amount) - cents(actual));
      const percentUsed = budget.amount > 0 ? Number(((actual / budget.amount) * 100).toFixed(1)) : 0;
      return {
        budget,
        category: data.categories.find((category) => category.id === budget.categoryId),
        account: data.accounts.find((account) => account.id === budget.accountId),
        actual,
        remaining,
        percentUsed,
        overBudget: actual > budget.amount
      };
    });
};

export const spendingByCategory = (data: AppData, period: string) => {
  const totals = new Map<string, number>();
  for (const transaction of data.transactions) {
    if (transaction.type !== "expense" || monthKey(transaction.date) !== period) continue;
    const key = transaction.categoryId ?? "uncategorized";
    totals.set(key, cents(totals.get(key) ?? 0) / 100 + Math.abs(transaction.amount));
  }

  return Array.from(totals.entries())
    .map(([categoryId, total]) => ({
      categoryId,
      name: data.categories.find((category) => category.id === categoryId)?.name ?? "Uncategorized",
      value: money(cents(total))
    }))
    .sort((a, b) => b.value - a.value);
};

export const throughMonth = (data: AppData, period: string): AppData => ({
  ...data,
  transactions: data.transactions.filter(t => t.date.slice(0, 7) <= period),
  transfers: data.transfers.filter(t => t.date.slice(0, 7) <= period)
});

export const monthlySubscriptions = (rules: RecurringRule[], period: string) => {
  const [year, month] = period.split("-").map(Number);
  const last = new Date(year, month, 0).getDate();
  const items = rules
    .filter(rule => rule.active && !rule.deletedAt && rule.frequency === "monthly" && rule.transactionType === "expense")
    .map(rule => ({
      rule, date: period + "-" + String(Math.min(last, Number(rule.startDate.slice(8, 10)))).padStart(2, "0")
    }))
    .filter(({rule, date}) => date >= rule.startDate && (!rule.endDate || date <= rule.endDate))
    .sort((a, b) => a.date.localeCompare(b.date) || a.rule.name.localeCompare(b.rule.name));
  return {items, total: money(items.reduce((sum, {rule}) => sum + cents(rule.amount), 0))};
};

export const netWorthTimeline = (data: AppData, months = 12, now = new Date()) => {
  const points: { month: string; netWorth: number }[] = [];
  for (let index = months - 1; index >= 0; index -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    const period = monthKey(date);
    points.push({ month: period, netWorth: calculateNetWorth(throughMonth(data, period)) });
  }
  return points;
};

export const monthlyCashFlow = (data: AppData, months = 12) => {
  const now = new Date();
  return Array.from({ length: months }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (months - 1 - index), 1);
    const period = monthKey(date);
    return {
      month: period,
      income: monthlyIncome(data.transactions, period),
      spending: monthlySpending(data.transactions, period),
      savingsRate: calculateSavingsRate(data.transactions, period)
    };
  });
};

export interface MonthlyCategoryComparisonRow {
  month: string;
  label: string;
  compactLabel: string;
  categoryTotals: Record<string, number>;
  total: number;
}

export interface MonthlyAccountComparisonRow {
  month: string;
  label: string;
  compactLabel: string;
  accountTotals: Record<string, number>;
  total: number;
}

const monthDateFromKey = (period: string) => new Date(`${period}-01T00:00:00`);

export const friendlyMonthLabel = (period: string) =>
  monthDateFromKey(period).toLocaleDateString("en-US", { month: "long", year: "numeric" });

export const compactMonthLabel = (period: string) =>
  monthDateFromKey(period).toLocaleDateString("en-US", { month: "short", year: "numeric" });

const monthIndex = (period: string) => {
  const [year, month] = period.split("-").map(Number);
  return year * 12 + month - 1;
};

const monthCountBetween = (startPeriod: string, endPeriod: string) =>
  Math.max(1, monthIndex(endPeriod) - monthIndex(startPeriod) + 1);

const periodFromValue = (value: string | undefined) => {
  if (!value) return undefined;
  if (/^\d{4}-\d{2}$/.test(value)) return value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return monthKey(value);
  return undefined;
};

export const dataHistoryMonths = (data: AppData, endDate = new Date()) => {
  const periods = [
    ...data.transactions.map((transaction) => periodFromValue(transaction.date)),
    ...data.transfers.map((transfer) => periodFromValue(transfer.date)),
    ...data.budgets.map((budget) => periodFromValue(budget.period)),
    ...(data.budgetAssignments ?? []).map((assignment) => assignment.period),
    ...data.reconciliationRecords.map((record) => periodFromValue(record.month)),
    ...(data.monthlyReviews ?? []).map((review) => periodFromValue(review.month)),
    ...data.recurringRules.map((rule) => periodFromValue(rule.startDate))
  ].filter((period): period is string => Boolean(period));

  if (!periods.length) return 1;

  const startPeriod = periods.sort()[0];
  const endPeriod = monthKey(endDate);
  return monthCountBetween(startPeriod, endPeriod);
};

export const monthlyCategoryComparison = (
  data: AppData,
  categoryIds: string[],
  months = 12,
  endDate = new Date()
): MonthlyCategoryComparisonRow[] => {
  const selectedCategoryIds = Array.from(new Set(categoryIds.filter(Boolean)));
  const selectedSet = new Set(selectedCategoryIds);
  const monthCount = Math.max(1, Math.floor(months));
  const rows = Array.from({ length: monthCount }, (_, index) => {
    const date = new Date(endDate.getFullYear(), endDate.getMonth() - (monthCount - 1 - index), 1);
    const period = monthKey(date);
    return {
      month: period,
      label: friendlyMonthLabel(period),
      compactLabel: compactMonthLabel(period),
      categoryTotals: Object.fromEntries(selectedCategoryIds.map((categoryId) => [categoryId, 0])),
      total: 0
    };
  });

  const rowByMonth = new Map(rows.map((row) => [row.month, row]));
  const categoryTotalsCents = new Map<string, number>();
  const monthTotalsCents = new Map<string, number>();

  for (const transaction of data.transactions) {
    if (transaction.type !== "expense" || !transaction.categoryId || !selectedSet.has(transaction.categoryId)) continue;
    const period = monthKey(transaction.date);
    if (!rowByMonth.has(period)) continue;
    const key = `${period}:${transaction.categoryId}`;
    const amountCents = cents(Math.abs(transaction.amount));
    categoryTotalsCents.set(key, (categoryTotalsCents.get(key) ?? 0) + amountCents);
    monthTotalsCents.set(period, (monthTotalsCents.get(period) ?? 0) + amountCents);
  }

  return rows.map((row) => {
    const categoryTotals = Object.fromEntries(
      selectedCategoryIds.map((categoryId) => [categoryId, money(categoryTotalsCents.get(`${row.month}:${categoryId}`) ?? 0)])
    );
    return {
      ...row,
      categoryTotals,
      total: money(monthTotalsCents.get(row.month) ?? 0)
    };
  });
};

export const monthlyAccountComparison = (
  data: AppData,
  accountIds: string[],
  months = 12,
  endDate = new Date()
): MonthlyAccountComparisonRow[] => monthlyAccountRows(data, accountIds, months, endDate, "spending");

export const monthlyAccountBalanceChanges = (
  data: AppData,
  months = 12,
  endDate = new Date()
): MonthlyAccountComparisonRow[] => {
  // Keep archived accounts so both sides of historical transfers still cancel.
  const accountIds = data.accounts.filter((account) => !account.deletedAt).map((account) => account.id);
  return monthlyAccountRows(data, accountIds, months, endDate, "balanceChange");
};

function monthlyAccountRows(
  data: AppData,
  accountIds: string[],
  months: number,
  endDate: Date,
  measure: "spending" | "balanceChange"
): MonthlyAccountComparisonRow[] {
  const selectedAccountIds = Array.from(new Set(accountIds.filter(Boolean)));
  const monthCount = Math.max(1, Math.floor(months));
  const byMonth = new Map<string, Map<string, number>>();
  for (let offset = monthCount - 1; offset >= 0; offset--) {
    const month = monthKey(new Date(endDate.getFullYear(), endDate.getMonth() - offset, 1));
    byMonth.set(month, new Map(selectedAccountIds.map((id) => [id, 0])));
  }
  const add = (date: string, accountId: string, amountCents: number) => {
    const totals = byMonth.get(date.slice(0, 7));
    if (totals?.has(accountId)) totals.set(accountId, (totals.get(accountId) ?? 0) + amountCents);
  };

  // Subtracting consecutive closing balances cancels the opening balance and all prior activity.
  for (const transaction of data.transactions) {
    if (transaction.deletedAt) continue;
    if (measure === "spending" && transaction.type !== "expense") continue;
    const amount = measure === "spending" ? Math.abs(transaction.amount) : signedTransactionAmount(transaction);
    add(transaction.date, transaction.accountId, cents(amount));
  }
  if (measure === "balanceChange") {
    for (const transfer of data.transfers) {
      if (transfer.deletedAt) continue;
      const amount = cents(transfer.amount);
      add(transfer.date, transfer.sourceAccountId, -amount);
      add(transfer.date, transfer.destinationAccountId, amount);
    }
  }

  return Array.from(byMonth, ([month, totals]) => ({
    month,
    label: friendlyMonthLabel(month),
    compactLabel: compactMonthLabel(month),
    accountTotals: Object.fromEntries(Array.from(totals, ([id, amount]) => [id, money(amount)])),
    total: money(Array.from(totals.values()).reduce((sum, amount) => sum + amount, 0))
  }));
}

export type AllocationCalculationInput = {
  destinationAccountId: string;
  allocationType: AllocationType;
  allocationValue: number;
};

export type AllocationCalculationLine = AllocationCalculationInput & {
  amount: number;
};

export const calculateSplitAllocations = (
  totalAmount: number,
  allocations: AllocationCalculationInput[]
): { lines: AllocationCalculationLine[]; totalAllocated: number; remainder: number; isBalanced: boolean } => {
  const totalCents = cents(totalAmount);
  const normalized = allocations.filter(
    (allocation) => allocation.destinationAccountId && Number.isFinite(Number(allocation.allocationValue)) && Number(allocation.allocationValue) > 0
  );

  const lines = normalized.map((allocation) => {
    const amountCents =
      allocation.allocationType === "fixed"
        ? cents(allocation.allocationValue)
        : Math.round((totalCents * Number(allocation.allocationValue)) / 100);
    return {
      ...allocation,
      allocationValue: Number(allocation.allocationValue),
      amount: money(amountCents)
    };
  });

  const rawAllocatedCents = normalized.reduce(
    (sum, allocation) =>
      sum +
      (allocation.allocationType === "fixed"
        ? cents(allocation.allocationValue)
        : (totalCents * Number(allocation.allocationValue)) / 100),
    0
  );
  const rawDifferenceCents = totalCents - Math.round(rawAllocatedCents);
  const roundedAllocatedCents = cents(lines.reduce((sum, line) => sum + line.amount, 0));
  const roundingDifferenceCents = totalCents - roundedAllocatedCents;

  if (lines.length && Math.abs(rawDifferenceCents) <= 1 && roundingDifferenceCents !== 0) {
    lines[lines.length - 1] = {
      ...lines[lines.length - 1],
      amount: money(cents(lines[lines.length - 1].amount) + roundingDifferenceCents)
    };
  }

  const totalAllocated = money(cents(lines.reduce((sum, line) => sum + line.amount, 0)));
  const remainder = money(totalCents - cents(totalAllocated));

  return {
    lines,
    totalAllocated,
    remainder,
    isBalanced: totalCents > 0 && lines.length > 0 && cents(totalAllocated) === totalCents && lines.every((line) => line.amount > 0)
  };
};

export const allocateRecurringAmount = (rule: RecurringRule): RecurringPreviewItem[] => {
  if (!rule.allocationRules.length) {
    return [
      {
        ruleId: rule.id,
        ruleName: rule.name,
        date: rule.startDate,
        transactionType: rule.transactionType,
        accountId: rule.accountId,
        amount: rule.amount,
        categoryId: rule.categoryId,
        tags: [...rule.tags],
        notes: rule.notes
      }
    ];
  }

  const totalCents = cents(rule.amount);
  let allocatedCents = 0;
  const fixedRules = rule.allocationRules.filter((allocation) => allocation.allocationType === "fixed");
  const percentageRules = rule.allocationRules.filter((allocation) => allocation.allocationType === "percentage");

  const items: RecurringPreviewItem[] = [];
  for (const allocation of fixedRules) {
    const amountCents = Math.min(cents(allocation.allocationValue), Math.max(totalCents - allocatedCents, 0));
    allocatedCents += amountCents;
    items.push({
      ruleId: rule.id,
      ruleName: rule.name,
      date: rule.startDate,
      transactionType: rule.transactionType,
      destinationAccountId: allocation.destinationAccountId,
      amount: money(amountCents),
      categoryId: rule.categoryId,
      tags: [...rule.tags],
      notes: rule.notes
    });
  }

  percentageRules.forEach((allocation, index) => {
    const isLast = index === percentageRules.length - 1;
    const amountCents = isLast
      ? Math.max(totalCents - allocatedCents, 0)
      : Math.round((totalCents * allocation.allocationValue) / 100);
    allocatedCents += amountCents;
    items.push({
      ruleId: rule.id,
      ruleName: rule.name,
      date: rule.startDate,
      transactionType: rule.transactionType,
      destinationAccountId: allocation.destinationAccountId,
      amount: money(amountCents),
      categoryId: rule.categoryId,
      tags: [...rule.tags],
      notes: rule.notes
    });
  });

  return items.filter((item) => item.amount > 0);
};

const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const addMonths = (date: Date, months: number) => new Date(date.getFullYear(), date.getMonth() + months, date.getDate());

const nextSemiMonthlyDate = (date: Date) => {
  if (date.getDate() < 15) return new Date(date.getFullYear(), date.getMonth(), 15);
  return new Date(date.getFullYear(), date.getMonth() + 1, 1);
};

const nextOccurrence = (date: Date, rule: RecurringRule) => {
  switch (rule.frequency) {
    case "weekly":
      return addDays(date, 7);
    case "bi-weekly":
      return addDays(date, 14);
    case "semi-monthly":
      return nextSemiMonthlyDate(date);
    case "monthly":
      return addMonths(date, 1);
    case "quarterly":
      return addMonths(date, 3);
    case "yearly":
      return addMonths(date, 12);
    case "custom":
      return addDays(date, Math.max(rule.customIntervalDays ?? 30, 1));
    default:
      return addMonths(date, 1);
  }
};

export const recurringPreview = (rules: RecurringRule[], horizonDays = 90): RecurringPreviewItem[] => {
  const today = new Date(`${todayIso()}T00:00:00`);
  const horizon = addDays(today, horizonDays);
  const items: RecurringPreviewItem[] = [];

  for (const rule of rules.filter((item) => item.active)) {
    let current = new Date(`${rule.startDate}T00:00:00`);
    const end = rule.endDate ? new Date(`${rule.endDate}T00:00:00`) : horizon;
    while (current < today) {
      current = nextOccurrence(current, rule);
    }

    while (current <= horizon && current <= end) {
      const date = current.toISOString().slice(0, 10);
      for (const item of allocateRecurringAmount(rule)) {
        items.push({ ...item, date });
      }
      current = nextOccurrence(current, rule);
    }
  }

  return items.sort((a, b) => a.date.localeCompare(b.date));
};

export const projectedRecurringBalances = (data: AppData, horizonDays = 90) => {
  const totals = new Map<string, number>();
  for (const item of recurringPreview(data.recurringRules, horizonDays)) {
    const accountId = item.destinationAccountId || item.accountId || "unassigned";
    totals.set(accountId, (totals.get(accountId) ?? 0) + cents(item.amount));
  }
  return Array.from(totals, ([accountId, amount]) => ({
    account: data.accounts.find((item) => item.id === accountId)?.name ?? "Unassigned",
    amount: money(amount)
  }));
};

export const taxRelevantTransactions = (data: AppData, year: number) =>
  data.transactions.filter((transaction) => {
    const category = data.categories.find((item) => item.id === transaction.categoryId);
    return transaction.date.startsWith(String(year)) && (transaction.taxRelevant || category?.type === "tax");
  });

const localDateOnly = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const localIsoDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const isSameLocalDate = (left: Date, right: Date) =>
  left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate();

const observedEmancipationDay = (year: number) => {
  const date = new Date(year, 3, 16);
  if (date.getDay() === 6) return new Date(year, 3, 15);
  if (date.getDay() === 0) return new Date(year, 3, 17);
  return date;
};

const adjustedFederalFilingDeadline = (filingYear: number) => {
  const emancipationDay = observedEmancipationDay(filingYear);
  let deadline = new Date(filingYear, 3, 15);

  while (deadline.getDay() === 0 || deadline.getDay() === 6 || isSameLocalDate(deadline, emancipationDay)) {
    deadline = addDays(deadline, 1);
  }

  return deadline;
};

export const nextTaxFilingDeadline = (today = new Date()) => {
  const current = localDateOnly(today);
  let filingYear = current.getFullYear();
  let deadline = adjustedFederalFilingDeadline(filingYear);

  if (current.getTime() > deadline.getTime()) {
    filingYear += 1;
    deadline = adjustedFederalFilingDeadline(filingYear);
  }

  const daysUntil = Math.ceil((deadline.getTime() - current.getTime()) / 86_400_000);
  const taxYear = filingYear - 1;

  return {
    date: localIsoDate(deadline),
    daysUntil,
    taxYear,
    label: `${taxYear} federal income tax return`
  };
};

export const trendInsights = (data: AppData) => {
  const now = new Date();
  const current = monthKey(now);
  const previous = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const threeMonthsAgo = monthKey(new Date(now.getFullYear(), now.getMonth() - 3, 1));
  const currentSpend = monthlySpending(data.transactions, current);
  const previousSpend = monthlySpending(data.transactions, previous);
  const savings = calculateSavingsRate(data.transactions, current);
  const investmentTotal = data.transactions
    .filter((item) => item.type === "investment_contribution" && item.date.startsWith(String(now.getFullYear())))
    .reduce((sum, item) => sum + item.amount, 0);

  const insights = [
    previousSpend > 0
      ? `Spending is ${currentSpend >= previousSpend ? "up" : "down"} ${Math.abs(((currentSpend - previousSpend) / previousSpend) * 100).toFixed(1)}% month-over-month.`
      : "Add last month's transactions to unlock month-over-month spending insight.",
    `Current savings rate is ${savings.toFixed(1)}%, excluding transfers and refunds.`,
    investmentTotal > 0
      ? `Year-to-date investment contributions total ${currency(investmentTotal)}.`
      : "No investment contributions recorded year-to-date.",
    `Budget analysis compares expense transactions only for periods from ${threeMonthsAgo} through ${current}.`
  ];

  return insights;
};

export const currency = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value || 0);
