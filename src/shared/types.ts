export type AccountType =
  | "Bills"
  | "Personal Spending"
  | "Emergency Fund"
  | "Savings"
  | "Investments"
  | "Cash"
  | "Other";

export type TransactionType =
  | "income"
  | "expense"
  | "transfer"
  | "refund"
  | "adjustment"
  | "investment_contribution";

export type CategoryType = "income" | "expense" | "transfer" | "tax" | "general";
export type Frequency = "weekly" | "bi-weekly" | "semi-monthly" | "monthly" | "quarterly" | "yearly" | "custom";
export type AllocationType = "percentage" | "fixed";
export type ReconciliationStatus = "open" | "balanced" | "needs_review";
export type TransactionSource = "manual" | "recurring" | "import" | "restored" | "seed";
export type BudgetScope = "category" | "account";

export interface AuditFields {
  createdAt?: string;
  updatedAt?: string;
  deletedAt?: string;
}

export interface Account extends AuditFields {
  id: string;
  name: string;
  type: AccountType;
  startingBalance: number;
  updatedAt?: string;
  archived: boolean;
  notes: string;
}

export interface Payee extends AuditFields {
  id: string;
  name: string;
}

export interface Transaction extends AuditFields {
  id: string;
  date: string;
  type: TransactionType;
  accountId: string;
  amount: number;
  categoryId?: string;
  tags: string[];
  notes: string;
  payeeId?: string;
  taxRelevant: boolean;
  reviewed: boolean;
  reconciled: boolean;
  recurringRuleId?: string;
  recurringRuleVersionId?: string;
  recurringGeneratedAt?: string;
  source?: TransactionSource;
  incomeSource?: string;
  depositGroupId?: string;
  depositGroupTotal?: number;
  importSource?: string;
  externalId?: string;
  importBatchId?: string;
  updatedAt: string;
}

export interface Transfer extends AuditFields {
  id: string;
  date: string;
  sourceAccountId: string;
  destinationAccountId: string;
  amount: number;
  notes: string;
  tags: string[];
  status: "scheduled" | "posted" | "reconciled";
  updatedAt: string;
}

export interface Category extends AuditFields {
  id: string;
  name: string;
  type: CategoryType;
  color: string;
  icon?: string;
  archived: boolean;
  updatedAt?: string;
}

export interface Tag extends AuditFields {
  id: string;
  name: string;
  color?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface BudgetPlan {
  id: string;
  name: string;
}

export interface BudgetAssignment {
  period: string;
  kind: "default" | "override";
  planId: string;
}

export interface Budget extends AuditFields {
  id: string;
  scope: BudgetScope;
  categoryId?: string;
  accountId?: string;
  planId?: string;
  /** Only present on limits from older backups. */
  period?: string;
  amount: number;
  notes: string;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AllocationRule extends AuditFields {
  id: string;
  recurringRuleId?: string;
  destinationAccountId: string;
  allocationType: AllocationType;
  allocationValue: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface RecurringRule extends AuditFields {
  id: string;
  name: string;
  payeeId?: string;
  transactionType: TransactionType;
  amount: number;
  frequency: Frequency;
  customIntervalDays?: number;
  startDate: string;
  endDate?: string;
  accountId?: string;
  allocationRules: AllocationRule[];
  categoryId?: string;
  tags: string[];
  notes: string;
  active: boolean;
  updatedAt: string;
}

export interface RecurringRuleVersion {
  id: string;
  recurringRuleId: string;
  versionNumber: number;
  effectiveFrom: string;
  amount: number;
  transactionType: TransactionType;
  frequency: Frequency;
  customIntervalDays?: number;
  startDate: string;
  endDate?: string;
  accountId?: string;
  categoryId?: string;
  allocationRules: AllocationRule[];
  tags: string[];
  notes: string;
  active: boolean;
  createdAt: string;
  replacedAt?: string;
}

export interface ReconciliationRecord extends AuditFields {
  id: string;
  accountId: string;
  month: string;
  startingBalance: number;
  calculatedEndingBalance: number;
  actualEndingBalance: number;
  difference: number;
  status: ReconciliationStatus;
  notes: string;
  updatedAt: string;
}

export interface MonthlyReview extends AuditFields {
  id: string;
  month: string;
  notes: string;
  updatedAt: string;
}

export interface AppSettings {
  accent: "teal" | "amber" | "magenta" | "blue" | "green";
  localDataNoticeDismissed: boolean;
  backupLocation: string;
  passwordProtectionPlaceholder: boolean;
  encryptionPlaceholder: boolean;
}

export interface AppData {
  version: number;
  accounts: Account[];
  payees: Payee[];
  transactions: Transaction[];
  transfers: Transfer[];
  categories: Category[];
  tags: Tag[];
  budgets: Budget[];
  budgetPlans?: BudgetPlan[];
  budgetAssignments?: BudgetAssignment[];
  recurringRules: RecurringRule[];
  recurringRuleVersions?: RecurringRuleVersion[];
  subscriptionDismissals?: string[];
  reconciliationRecords: ReconciliationRecord[];
  monthlyReviews: MonthlyReview[];
  settings: AppSettings;
  updatedAt: string;
}

export interface BalanceSnapshot {
  accountId: string;
  accountName: string;
  type: AccountType;
  balance: number;
  archived: boolean;
}

export interface DashboardSummary {
  netWorth: number;
  monthlyIncome: number;
  monthlySpending: number;
  monthlyRefunds: number;
  savingsRate: number;
  unreconciledAccounts: number;
  balances: BalanceSnapshot[];
}

export interface BudgetPerformance {
  budget: Budget;
  category?: Category;
  account?: Account;
  actual: number;
  remaining: number;
  percentUsed: number;
  overBudget: boolean;
}

export interface RecurringPreviewItem {
  ruleId: string;
  ruleName: string;
  date: string;
  transactionType: TransactionType;
  destinationAccountId?: string;
  accountId?: string;
  amount: number;
  categoryId?: string;
  tags: string[];
  notes: string;
}
