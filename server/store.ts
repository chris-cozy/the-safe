import { nameKey, supportsPayee } from "../src/shared/payees";
import Database from "better-sqlite3";
import { existsSync, mkdirSync, readFileSync } from "fs";
import path from "path";
import type {
  Account,
  AccountType,
  AllocationRule,
  AllocationType,
  AppData,
  AppSettings,
  Budget,
  BudgetAssignment,
  BudgetPlan,
  Category,
  CategoryType,
  Frequency,
  BudgetScope,
  MonthlyReview,
  ReconciliationRecord,
  ReconciliationStatus,
  RecurringRule,
  RecurringRuleVersion,
  Tag,
  Transaction,
  TransactionSource,
  TransactionType,
  Transfer
} from "../src/shared/types";
import { createEmptyData, createSeedData } from "../src/shared/seed";

const configuredDataDir = process.env.DATA_DIR || path.resolve(process.cwd(), "data");
const dbFile = process.env.DATABASE_PATH || process.env.SQLITE_PATH || path.join(configuredDataDir, "the-safe.db");
const legacyJsonFile = process.env.LEGACY_JSON_FILE || path.join(configuredDataDir, "the-safe-data.json");
const schemaVersion = 8;
type BudgetData = Pick<AppData, "budgets" | "budgetPlans" | "budgetAssignments">;
const isBudgetMonth = (period: unknown): period is string =>
  typeof period === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(period);

const accountTypes: AccountType[] = ["Bills", "Personal Spending", "Emergency Fund", "Savings", "Investments", "Cash", "Other"];
const transactionTypes: TransactionType[] = ["income", "expense", "transfer", "refund", "adjustment", "investment_contribution"];
const categoryTypes: CategoryType[] = ["income", "expense", "transfer", "tax", "general"];
const frequencies: Frequency[] = ["weekly", "bi-weekly", "semi-monthly", "monthly", "quarterly", "yearly", "custom"];
const allocationTypes: AllocationType[] = ["percentage", "fixed"];
const reconciliationStatuses: ReconciliationStatus[] = ["open", "balanced", "needs_review"];
const transferStatuses: Transfer["status"][] = ["scheduled", "posted", "reconciled"];
const transactionSources: TransactionSource[] = ["manual", "recurring", "import", "restored", "seed"];
const accents: AppSettings["accent"][] = ["teal", "amber", "magenta", "blue", "green"];

const sqlList = (items: string[]) => items.map((item) => `'${item.replace(/'/g, "''")}'`).join(", ");
const now = () => new Date().toISOString();
const cents = (value: number) => Math.round((Number(value) || 0) * 100);
const money = (valueInCents: number) => Number((valueInCents / 100).toFixed(2));
const boolToInt = (value: boolean | undefined) => (value ? 1 : 0);
const intToBool = (value: unknown) => Number(value) === 1;
const nullable = (value: unknown) => (value === undefined || value === null || value === "" ? null : String(value));
const jsonArray = (value: unknown) => JSON.stringify(Array.isArray(value) ? value : []);

type Row = Record<string, unknown>;

const isAppData = (value: unknown): value is AppData => {
  const candidate = value as Partial<AppData>;
  return Boolean(
    candidate &&
      Array.isArray(candidate.accounts) &&
      Array.isArray(candidate.transactions) &&
      Array.isArray(candidate.transfers) &&
      Array.isArray(candidate.categories) &&
      Array.isArray(candidate.tags) &&
      Array.isArray(candidate.budgets) &&
      (candidate.budgetPlans === undefined || Array.isArray(candidate.budgetPlans)) &&
      (candidate.budgetAssignments === undefined || Array.isArray(candidate.budgetAssignments)) &&
      Array.isArray(candidate.recurringRules) &&
      Array.isArray(candidate.reconciliationRecords) &&
      candidate.settings
  );
};

const parseJsonArray = <T>(value: unknown): T[] => {
  if (typeof value !== "string" || !value.trim()) return [];
  const parsed = JSON.parse(value);
  return Array.isArray(parsed) ? parsed : [];
};

const normalizeTimestamp = (value: string | undefined, fallback: string) => value || fallback;

const assertEnum = <T extends string>(errors: string[], label: string, value: unknown, allowed: readonly T[]) => {
  if (!allowed.includes(value as T)) errors.push(`${label} must be one of: ${allowed.join(", ")}.`);
};

const assertDate = (errors: string[], label: string, value: string | undefined) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) errors.push(`${label} must be an ISO date (YYYY-MM-DD).`);
};

const assertMonth = (errors: string[], label: string, value: string | undefined) => {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) errors.push(`${label} must be a month key (YYYY-MM).`);
};

const assertUnique = (errors: string[], label: string, values: string[]) => {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) errors.push(`${label} contains duplicate id ${value}.`);
    seen.add(value);
  }
};

const recurringSnapshot = (rule: RecurringRule) =>
  JSON.stringify({
    transactionType: rule.transactionType,
    amount: Number(rule.amount),
    frequency: rule.frequency,
    customIntervalDays: rule.customIntervalDays ?? null,
    startDate: rule.startDate,
    endDate: rule.endDate ?? null,
    accountId: rule.accountId ?? null,
    categoryId: rule.categoryId ?? null,
    allocationRules: [...rule.allocationRules]
      .map((allocation) => ({
        destinationAccountId: allocation.destinationAccountId,
        allocationType: allocation.allocationType,
        allocationValue: Number(allocation.allocationValue)
      }))
      .sort((a, b) => `${a.destinationAccountId}:${a.allocationType}`.localeCompare(`${b.destinationAccountId}:${b.allocationType}`)),
    tags: [...rule.tags].sort(),
    notes: rule.notes,
    active: rule.active
  });

const versionFromRule = (rule: RecurringRule, versionNumber: number, effectiveFrom: string, replacedAt?: string): RecurringRuleVersion => ({
  id: `${rule.id}:v${versionNumber}`,
  recurringRuleId: rule.id,
  versionNumber,
  effectiveFrom,
  amount: rule.amount,
  transactionType: rule.transactionType,
  frequency: rule.frequency,
  customIntervalDays: rule.customIntervalDays,
  startDate: rule.startDate,
  endDate: rule.endDate,
  accountId: rule.accountId,
  categoryId: rule.categoryId,
  allocationRules: structuredClone(rule.allocationRules),
  tags: [...rule.tags],
  notes: rule.notes,
  active: rule.active,
  createdAt: effectiveFrom,
  replacedAt
});

export class LocalStore {
  private db: Database.Database;

  constructor() {
    mkdirSync(configuredDataDir, { recursive: true });
    this.db = new Database(dbFile);
    this.db.pragma("foreign_keys = ON");
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("synchronous = NORMAL");
    this.migrate();
    this.seedIfEmpty();
  }

  get dataDir() {
    return configuredDataDir;
  }

  get dataFile() {
    return dbFile;
  }

  get dbFile() {
    return dbFile;
  }

  get(options: { includeDeleted?: boolean } = {}) {
    return this.readAppData(Boolean(options.includeDeleted));
  }

  update(mutator: (data: AppData) => void) {
    const previous = this.readAppData(true);
    const next = structuredClone(previous);
    mutator(next);
    next.updatedAt = now();
    next.recurringRuleVersions = this.reconcileRecurringVersions(previous, next);
    this.replaceInternal(next);
    return this.get();
  }

  replace(nextData: AppData) {
    if (!isAppData(nextData)) {
      throw new Error("Backup file does not contain a valid The Safe data set.");
    }
    const prepared = this.ensureRecurringVersions({ ...structuredClone(nextData), updatedAt: now() });
    this.replaceInternal(prepared);
    return this.get();
  }

  reset() {
    const seed = this.ensureRecurringVersions(createSeedData());
    this.replaceInternal(seed);
    return this.get();
  }

  clear() {
    const empty = this.ensureRecurringVersions(createEmptyData());
    this.replaceInternal(empty);
    return this.get();
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);

    const applied = this.db.prepare("SELECT MAX(version) AS version FROM schema_migrations").get() as { version?: number };
    const ensureTransactionColumns = () => {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS payees (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL CHECK(length(trim(name)) > 0),
          name_key TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      const transactionsTable = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'transactions'").get();
      if (!transactionsTable) return;

      const transactionColumns = new Set((this.db.prepare("PRAGMA table_info(transactions)").all() as Row[]).map((row) => String(row.name)));
      if (!transactionColumns.has("payee_id")) this.db.exec("ALTER TABLE transactions ADD COLUMN payee_id TEXT REFERENCES payees(id);");
      this.db.exec("CREATE INDEX IF NOT EXISTS idx_transaction_payee ON transactions(payee_id)");
      if (!transactionColumns.has("import_source")) this.db.exec("ALTER TABLE transactions ADD COLUMN import_source TEXT;");
      if (!transactionColumns.has("external_id")) this.db.exec("ALTER TABLE transactions ADD COLUMN external_id TEXT;");
      if (!transactionColumns.has("income_source")) this.db.exec("ALTER TABLE transactions ADD COLUMN income_source TEXT;");
      if (!transactionColumns.has("deposit_group_id")) this.db.exec("ALTER TABLE transactions ADD COLUMN deposit_group_id TEXT;");
      if (!transactionColumns.has("deposit_group_total_cents")) this.db.exec("ALTER TABLE transactions ADD COLUMN deposit_group_total_cents INTEGER;");
      this.db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_import_identity
        ON transactions(account_id, lower(import_source), external_id)
        WHERE deleted_at IS NULL AND import_source IS NOT NULL AND external_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_transactions_income_source_date ON transactions(income_source, date);
        CREATE INDEX IF NOT EXISTS idx_transactions_deposit_group ON transactions(deposit_group_id);
      `);
    };
    const ensureMonthlyReviewTable = () => {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS monthly_reviews (
          id TEXT PRIMARY KEY,
          month TEXT NOT NULL,
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_monthly_reviews_month ON monthly_reviews(month);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_monthly_reviews_month_active ON monthly_reviews(month) WHERE deleted_at IS NULL;
      `);
    };
    const migrateBudgets = () => {
      // Prior versions attached limits directly to months. Reuse the backup
      // conversion so a restored ledger and an upgraded database agree.
      const columns = this.db.prepare("PRAGMA table_info(budgets)").all() as Row[];
      const legacy = columns.some((column) => column.name === "period");
      const previous = legacy ? (this.db.prepare("SELECT * FROM budgets").all() as Row[]).map(this.rowToBudget) : [];
      if (legacy) this.db.exec("DROP TABLE budgets");
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS budget_plans (
          id TEXT PRIMARY KEY NOT NULL CHECK (length(trim(id)) > 0),
          name TEXT COLLATE NOCASE NOT NULL UNIQUE CHECK (length(trim(name)) > 0)
        );
        CREATE TABLE IF NOT EXISTS budget_assignments (
          period TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('default', 'override')),
          plan_id TEXT NOT NULL REFERENCES budget_plans(id),
          PRIMARY KEY (period, kind)
        );
        CREATE TABLE IF NOT EXISTS budgets (
          id TEXT PRIMARY KEY,
          scope TEXT NOT NULL CHECK (scope IN ('category', 'account')),
          category_id TEXT REFERENCES categories(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          account_id TEXT REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          plan_id TEXT NOT NULL REFERENCES budget_plans(id),
          amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
          notes TEXT NOT NULL DEFAULT '',
          active INTEGER NOT NULL CHECK (active IN (0, 1)),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT,
          CHECK (
            (scope = 'category' AND category_id IS NOT NULL AND account_id IS NULL) OR
            (scope = 'account' AND account_id IS NOT NULL AND category_id IS NULL)
          )
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_category_plan_active
          ON budgets(plan_id, category_id) WHERE deleted_at IS NULL AND scope = 'category';
        CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_account_plan_active
          ON budgets(plan_id, account_id) WHERE deleted_at IS NULL AND scope = 'account';
      `);
      if (legacy) this.insertBudgets(this.normalizeBudgets({ budgets: previous }), now());
    };

    if ((applied.version ?? 0) >= schemaVersion) {
      ensureTransactionColumns();
      ensureMonthlyReviewTable();
      return;
    }

    const apply = this.db.transaction(() => {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS app_metadata (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          accent TEXT NOT NULL CHECK (accent IN (${sqlList(accents)})),
          local_data_notice_dismissed INTEGER NOT NULL CHECK (local_data_notice_dismissed IN (0, 1)),
          backup_location TEXT NOT NULL,
          password_protection_placeholder INTEGER NOT NULL CHECK (password_protection_placeholder IN (0, 1)),
          encryption_placeholder INTEGER NOT NULL CHECK (encryption_placeholder IN (0, 1)),
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS accounts (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL CHECK (length(trim(name)) > 0),
          type TEXT NOT NULL CHECK (type IN (${sqlList(accountTypes)})),
          starting_balance_cents INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          archived INTEGER NOT NULL CHECK (archived IN (0, 1)),
          notes TEXT NOT NULL DEFAULT '',
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS categories (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL CHECK (length(trim(name)) > 0),
          type TEXT NOT NULL CHECK (type IN (${sqlList(categoryTypes)})),
          color TEXT NOT NULL,
          icon TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          archived INTEGER NOT NULL CHECK (archived IN (0, 1)),
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS tags (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL CHECK (length(trim(name)) > 0),
          color TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS recurring_rules (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL CHECK (length(trim(name)) > 0),
          transaction_type TEXT NOT NULL CHECK (transaction_type IN (${sqlList(transactionTypes)})),
          amount_cents INTEGER NOT NULL CHECK (amount_cents <> 0),
          frequency TEXT NOT NULL CHECK (frequency IN (${sqlList(frequencies)})),
          custom_interval_days INTEGER,
          start_date TEXT NOT NULL,
          end_date TEXT,
          account_id TEXT REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          category_id TEXT REFERENCES categories(id) ON UPDATE CASCADE ON DELETE SET NULL,
          notes TEXT NOT NULL DEFAULT '',
          active INTEGER NOT NULL CHECK (active IN (0, 1)),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT,
          CHECK (custom_interval_days IS NULL OR custom_interval_days > 0),
          CHECK (end_date IS NULL OR end_date >= start_date)
        );

        CREATE TABLE IF NOT EXISTS recurring_rule_versions (
          id TEXT PRIMARY KEY,
          recurring_rule_id TEXT NOT NULL REFERENCES recurring_rules(id) ON UPDATE CASCADE ON DELETE CASCADE,
          version_number INTEGER NOT NULL CHECK (version_number > 0),
          effective_from TEXT NOT NULL,
          amount_cents INTEGER NOT NULL CHECK (amount_cents <> 0),
          transaction_type TEXT NOT NULL CHECK (transaction_type IN (${sqlList(transactionTypes)})),
          frequency TEXT NOT NULL CHECK (frequency IN (${sqlList(frequencies)})),
          custom_interval_days INTEGER,
          start_date TEXT NOT NULL,
          end_date TEXT,
          account_id TEXT REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          category_id TEXT REFERENCES categories(id) ON UPDATE CASCADE ON DELETE SET NULL,
          allocation_snapshot_json TEXT NOT NULL,
          tags_snapshot_json TEXT NOT NULL,
          notes TEXT NOT NULL DEFAULT '',
          active INTEGER NOT NULL CHECK (active IN (0, 1)),
          created_at TEXT NOT NULL,
          replaced_at TEXT,
          UNIQUE (recurring_rule_id, version_number)
        );

        CREATE TABLE IF NOT EXISTS allocation_rules (
          id TEXT PRIMARY KEY,
          recurring_rule_id TEXT NOT NULL REFERENCES recurring_rules(id) ON UPDATE CASCADE ON DELETE CASCADE,
          destination_account_id TEXT NOT NULL REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          allocation_type TEXT NOT NULL CHECK (allocation_type IN (${sqlList(allocationTypes)})),
          allocation_value REAL NOT NULL CHECK (allocation_value > 0),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS recurring_rule_tags (
          recurring_rule_id TEXT NOT NULL REFERENCES recurring_rules(id) ON UPDATE CASCADE ON DELETE CASCADE,
          tag_id TEXT NOT NULL REFERENCES tags(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          position INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (recurring_rule_id, tag_id)
        );

        CREATE TABLE IF NOT EXISTS transactions (
          id TEXT PRIMARY KEY,
          date TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN (${sqlList(transactionTypes)})),
          account_id TEXT NOT NULL REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          amount_cents INTEGER NOT NULL CHECK (amount_cents <> 0),
          category_id TEXT REFERENCES categories(id) ON UPDATE CASCADE ON DELETE SET NULL,
          notes TEXT NOT NULL DEFAULT '',
          tax_relevant INTEGER NOT NULL CHECK (tax_relevant IN (0, 1)),
          reviewed INTEGER NOT NULL CHECK (reviewed IN (0, 1)),
          reconciled INTEGER NOT NULL CHECK (reconciled IN (0, 1)),
          recurring_rule_id TEXT REFERENCES recurring_rules(id) ON UPDATE CASCADE ON DELETE SET NULL,
          recurring_rule_version_id TEXT REFERENCES recurring_rule_versions(id) ON UPDATE CASCADE ON DELETE SET NULL,
          recurring_generated_at TEXT,
          source TEXT NOT NULL CHECK (source IN (${sqlList(transactionSources)})),
          income_source TEXT,
          deposit_group_id TEXT,
          deposit_group_total_cents INTEGER,
          import_source TEXT,
          external_id TEXT,
          import_batch_id TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT,
          CHECK (deposit_group_total_cents IS NULL OR deposit_group_total_cents > 0)
        );

        CREATE TABLE IF NOT EXISTS transaction_tags (
          transaction_id TEXT NOT NULL REFERENCES transactions(id) ON UPDATE CASCADE ON DELETE CASCADE,
          tag_id TEXT NOT NULL REFERENCES tags(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          position INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (transaction_id, tag_id)
        );

        CREATE TABLE IF NOT EXISTS transfers (
          id TEXT PRIMARY KEY,
          date TEXT NOT NULL,
          source_account_id TEXT NOT NULL REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          destination_account_id TEXT NOT NULL REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
          notes TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL CHECK (status IN (${sqlList(transferStatuses)})),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT,
          CHECK (source_account_id <> destination_account_id)
        );

        CREATE TABLE IF NOT EXISTS transfer_tags (
          transfer_id TEXT NOT NULL REFERENCES transfers(id) ON UPDATE CASCADE ON DELETE CASCADE,
          tag_id TEXT NOT NULL REFERENCES tags(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          position INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (transfer_id, tag_id)
        );

        CREATE TABLE IF NOT EXISTS reconciliation_records (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL REFERENCES accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          month TEXT NOT NULL,
          starting_balance_cents INTEGER NOT NULL,
          calculated_ending_balance_cents INTEGER NOT NULL,
          actual_ending_balance_cents INTEGER NOT NULL,
          difference_cents INTEGER NOT NULL,
          status TEXT NOT NULL CHECK (status IN (${sqlList(reconciliationStatuses)})),
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS monthly_reviews (
          id TEXT PRIMARY KEY,
          month TEXT NOT NULL,
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT
        );

        CREATE TABLE IF NOT EXISTS subscription_dismissals (
          id TEXT PRIMARY KEY NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_accounts_archived ON accounts(archived);
        CREATE INDEX IF NOT EXISTS idx_categories_type ON categories(type);
        CREATE INDEX IF NOT EXISTS idx_transactions_account_date ON transactions(account_id, date);
        CREATE INDEX IF NOT EXISTS idx_transactions_category_date ON transactions(category_id, date);
        CREATE INDEX IF NOT EXISTS idx_transactions_tax_date ON transactions(tax_relevant, date);
        CREATE INDEX IF NOT EXISTS idx_transfers_source_date ON transfers(source_account_id, date);
        CREATE INDEX IF NOT EXISTS idx_transfers_destination_date ON transfers(destination_account_id, date);
        CREATE INDEX IF NOT EXISTS idx_recurring_rules_active ON recurring_rules(active);
        CREATE INDEX IF NOT EXISTS idx_reconciliation_account_month ON reconciliation_records(account_id, month);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_reconciliation_account_month_active ON reconciliation_records(account_id, month) WHERE deleted_at IS NULL;
        CREATE INDEX IF NOT EXISTS idx_monthly_reviews_month ON monthly_reviews(month);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_monthly_reviews_month_active ON monthly_reviews(month) WHERE deleted_at IS NULL;
      `);

      ensureTransactionColumns();
      ensureMonthlyReviewTable();
      migrateBudgets();
      const ruleColumns = this.db.prepare("PRAGMA table_info(recurring_rules)").all() as Row[];
      if (!ruleColumns.some((column) => column.name === "payee_id")) {
        this.db.exec("ALTER TABLE recurring_rules ADD COLUMN payee_id TEXT REFERENCES payees(id)");
      }

      this.db.prepare("INSERT OR REPLACE INTO app_metadata (key, value) VALUES ('schema_version', ?)").run(String(schemaVersion));
      this.db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(schemaVersion, now());
    });

    apply();
  }

  private seedIfEmpty() {
    const settingsCount = this.db.prepare("SELECT COUNT(*) AS count FROM app_settings").get() as { count: number };
    if (settingsCount.count > 0) return;

    const count = this.db.prepare("SELECT COUNT(*) AS count FROM accounts").get() as { count: number };
    if (count.count > 0) return;

    let initialData: AppData;
    if (existsSync(legacyJsonFile)) {
      const parsed = JSON.parse(readFileSync(legacyJsonFile, "utf8"));
      initialData = isAppData(parsed) ? parsed : createSeedData();
    } else {
      initialData = createSeedData();
    }

    this.replaceInternal(this.ensureRecurringVersions(initialData));
  }

  private readAppData(includeDeleted: boolean): AppData {
    const whereActive = includeDeleted ? "" : " WHERE deleted_at IS NULL";
    const accounts = (this.db.prepare(`SELECT * FROM accounts${whereActive} ORDER BY name`).all() as Row[]).map(this.rowToAccount);
    const categories = (this.db.prepare(`SELECT * FROM categories${whereActive} ORDER BY name`).all() as Row[]).map(this.rowToCategory);
    const tags = (this.db.prepare(`SELECT * FROM tags${whereActive} ORDER BY name`).all() as Row[]).map(this.rowToTag);
    const payees = (this.db.prepare("SELECT * FROM payees ORDER BY name_key").all() as Row[]).map(row => ({
      id: String(row.id), name: String(row.name), createdAt: String(row.created_at), updatedAt: String(row.updated_at)
    }));
    const recurringTagMap = this.readTagMap("recurring_rule_tags", "recurring_rule_id");
    const transactionTagMap = this.readTagMap("transaction_tags", "transaction_id");
    const transferTagMap = this.readTagMap("transfer_tags", "transfer_id");

    const recurringRules = (this.db.prepare(`SELECT * FROM recurring_rules${whereActive} ORDER BY name`).all() as Row[]).map((row) =>
      this.rowToRecurringRule(row, recurringTagMap.get(String(row.id)) ?? [], includeDeleted)
    );
    const recurringRuleVersions = (this.db.prepare("SELECT * FROM recurring_rule_versions ORDER BY recurring_rule_id, version_number").all() as Row[]).map(
      this.rowToRecurringRuleVersion
    );
    const subscriptionDismissals = this.db.prepare("SELECT id FROM subscription_dismissals ORDER BY id").pluck().all() as string[];
    const transactions = (this.db.prepare(`SELECT * FROM transactions${whereActive} ORDER BY date DESC, created_at DESC`).all() as Row[]).map((row) =>
      this.rowToTransaction(row, transactionTagMap.get(String(row.id)) ?? [])
    );
    const transfers = (this.db.prepare(`SELECT * FROM transfers${whereActive} ORDER BY date DESC, created_at DESC`).all() as Row[]).map((row) =>
      this.rowToTransfer(row, transferTagMap.get(String(row.id)) ?? [])
    );
    const budgetPlans = this.db.prepare("SELECT id, name FROM budget_plans ORDER BY name").all() as BudgetPlan[];
    const budgetAssignments = this.db.prepare(
      "SELECT period, kind, plan_id AS planId FROM budget_assignments ORDER BY period, kind"
    ).all() as BudgetAssignment[];
    const budgets = (this.db.prepare(`SELECT * FROM budgets${whereActive} ORDER BY rowid`).all() as Row[]).map(this.rowToBudget);
    const reconciliationRecords = (this.db.prepare(`SELECT * FROM reconciliation_records${whereActive} ORDER BY month DESC`).all() as Row[]).map(
      this.rowToReconciliationRecord
    );
    const monthlyReviews = (this.db.prepare(`SELECT * FROM monthly_reviews${whereActive} ORDER BY month DESC`).all() as Row[]).map(this.rowToMonthlyReview);
    const settings = this.readSettings();
    const metadata = this.db.prepare("SELECT value FROM app_metadata WHERE key = 'updated_at'").get() as { value?: string } | undefined;

    return {
      version: schemaVersion,
      payees,
      accounts,
      transactions,
      transfers,
      categories,
      tags,
      budgets,
      budgetPlans,
      budgetAssignments,
      recurringRules,
      recurringRuleVersions,
      subscriptionDismissals,
      reconciliationRecords,
      monthlyReviews,
      settings,
      updatedAt: metadata?.value ?? now()
    };
  }

  private readTagMap(tableName: "recurring_rule_tags" | "transaction_tags" | "transfer_tags", ownerColumn: string) {
    const map = new Map<string, string[]>();
    const rows = this.db.prepare(`SELECT ${ownerColumn} AS owner_id, tag_id FROM ${tableName} ORDER BY position`).all() as Row[];
    for (const row of rows) {
      const ownerId = String(row.owner_id);
      const values = map.get(ownerId) ?? [];
      values.push(String(row.tag_id));
      map.set(ownerId, values);
    }
    return map;
  }

  private readSettings(): AppSettings {
    const row = this.db.prepare("SELECT * FROM app_settings WHERE id = 1").get() as Row | undefined;
    if (!row) {
      return {
        accent: "teal",
        localDataNoticeDismissed: false,
        backupLocation: "Manual download",
        passwordProtectionPlaceholder: false,
        encryptionPlaceholder: false
      };
    }
    return {
      accent: String(row.accent) as AppSettings["accent"],
      localDataNoticeDismissed: intToBool(row.local_data_notice_dismissed),
      backupLocation: String(row.backup_location),
      passwordProtectionPlaceholder: intToBool(row.password_protection_placeholder),
      encryptionPlaceholder: intToBool(row.encryption_placeholder)
    };
  }

  private rowToAccount = (row: Row): Account => ({
    id: String(row.id),
    name: String(row.name),
    type: String(row.type) as AccountType,
    startingBalance: money(Number(row.starting_balance_cents)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    archived: intToBool(row.archived),
    notes: String(row.notes ?? ""),
    deletedAt: row.deleted_at ? String(row.deleted_at) : undefined
  });

  private rowToCategory = (row: Row): Category => ({
    id: String(row.id),
    name: String(row.name),
    type: String(row.type) as CategoryType,
    color: String(row.color),
    icon: row.icon ? String(row.icon) : undefined,
    archived: intToBool(row.archived),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at ? String(row.deleted_at) : undefined
  });

  private rowToTag = (row: Row): Tag => ({
    id: String(row.id),
    name: String(row.name),
    color: row.color ? String(row.color) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at ? String(row.deleted_at) : undefined
  });

  private rowToRecurringRule(row: Row, tags: string[], includeDeleted: boolean): RecurringRule {
    const allocationWhere = includeDeleted ? "" : " AND deleted_at IS NULL";
    const allocationRows = this.db
      .prepare(`SELECT * FROM allocation_rules WHERE recurring_rule_id = ?${allocationWhere} ORDER BY rowid`)
      .all(String(row.id)) as Row[];
    return {
      id: String(row.id),
      name: String(row.name),
      payeeId: row.payee_id ? String(row.payee_id) : undefined,
      transactionType: String(row.transaction_type) as TransactionType,
      amount: money(Number(row.amount_cents)),
      frequency: String(row.frequency) as Frequency,
      customIntervalDays: row.custom_interval_days === null ? undefined : Number(row.custom_interval_days),
      startDate: String(row.start_date),
      endDate: row.end_date ? String(row.end_date) : undefined,
      accountId: row.account_id ? String(row.account_id) : undefined,
      allocationRules: allocationRows.map(this.rowToAllocationRule),
      categoryId: row.category_id ? String(row.category_id) : undefined,
      tags,
      notes: String(row.notes ?? ""),
      active: intToBool(row.active),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      deletedAt: row.deleted_at ? String(row.deleted_at) : undefined
    };
  }

  private rowToAllocationRule = (row: Row): AllocationRule => ({
    id: String(row.id),
    recurringRuleId: String(row.recurring_rule_id),
    destinationAccountId: String(row.destination_account_id),
    allocationType: String(row.allocation_type) as AllocationType,
    allocationValue: Number(row.allocation_value),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at ? String(row.deleted_at) : undefined
  });

  private rowToRecurringRuleVersion = (row: Row): RecurringRuleVersion => ({
    id: String(row.id),
    recurringRuleId: String(row.recurring_rule_id),
    versionNumber: Number(row.version_number),
    effectiveFrom: String(row.effective_from),
    amount: money(Number(row.amount_cents)),
    transactionType: String(row.transaction_type) as TransactionType,
    frequency: String(row.frequency) as Frequency,
    customIntervalDays: row.custom_interval_days === null ? undefined : Number(row.custom_interval_days),
    startDate: String(row.start_date),
    endDate: row.end_date ? String(row.end_date) : undefined,
    accountId: row.account_id ? String(row.account_id) : undefined,
    categoryId: row.category_id ? String(row.category_id) : undefined,
    allocationRules: parseJsonArray<AllocationRule>(row.allocation_snapshot_json),
    tags: parseJsonArray<string>(row.tags_snapshot_json),
    notes: String(row.notes ?? ""),
    active: intToBool(row.active),
    createdAt: String(row.created_at),
    replacedAt: row.replaced_at ? String(row.replaced_at) : undefined
  });

  private rowToTransaction = (row: Row, tags: string[]): Transaction => ({
    id: String(row.id),
    date: String(row.date),
    type: String(row.type) as TransactionType,
    accountId: String(row.account_id),
    amount: money(Number(row.amount_cents)),
    categoryId: row.category_id ? String(row.category_id) : undefined,
    tags,
    notes: String(row.notes ?? ""),
    payeeId: row.payee_id ? String(row.payee_id) : undefined,
    taxRelevant: intToBool(row.tax_relevant),
    reviewed: intToBool(row.reviewed),
    reconciled: intToBool(row.reconciled),
    recurringRuleId: row.recurring_rule_id ? String(row.recurring_rule_id) : undefined,
    recurringRuleVersionId: row.recurring_rule_version_id ? String(row.recurring_rule_version_id) : undefined,
    recurringGeneratedAt: row.recurring_generated_at ? String(row.recurring_generated_at) : undefined,
    source: String(row.source) as TransactionSource,
    incomeSource: row.income_source ? String(row.income_source) : undefined,
    depositGroupId: row.deposit_group_id ? String(row.deposit_group_id) : undefined,
    depositGroupTotal: row.deposit_group_total_cents === null || row.deposit_group_total_cents === undefined ? undefined : money(Number(row.deposit_group_total_cents)),
    importSource: row.import_source ? String(row.import_source) : undefined,
    externalId: row.external_id ? String(row.external_id) : undefined,
    importBatchId: row.import_batch_id ? String(row.import_batch_id) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at ? String(row.deleted_at) : undefined
  });

  private rowToTransfer = (row: Row, tags: string[]): Transfer => ({
    id: String(row.id),
    date: String(row.date),
    sourceAccountId: String(row.source_account_id),
    destinationAccountId: String(row.destination_account_id),
    amount: money(Number(row.amount_cents)),
    notes: String(row.notes ?? ""),
    tags,
    status: String(row.status) as Transfer["status"],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at ? String(row.deleted_at) : undefined
  });

  private rowToBudget = (row: Row): Budget => ({
    id: String(row.id),
    scope: String(row.scope ?? (row.account_id ? "account" : "category")) as BudgetScope,
    categoryId: row.category_id ? String(row.category_id) : undefined,
    accountId: row.account_id ? String(row.account_id) : undefined,
    ...("period" in row ? { period: String(row.period) } : { planId: String(row.plan_id) }),
    amount: money(Number(row.amount_cents)),
    notes: String(row.notes ?? ""),
    active: intToBool(row.active),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at ? String(row.deleted_at) : undefined
  });

  private rowToReconciliationRecord = (row: Row): ReconciliationRecord => ({
    id: String(row.id),
    accountId: String(row.account_id),
    month: String(row.month),
    startingBalance: money(Number(row.starting_balance_cents)),
    calculatedEndingBalance: money(Number(row.calculated_ending_balance_cents)),
    actualEndingBalance: money(Number(row.actual_ending_balance_cents)),
    difference: money(Number(row.difference_cents)),
    status: String(row.status) as ReconciliationStatus,
    notes: String(row.notes ?? ""),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at ? String(row.deleted_at) : undefined
  });

  private rowToMonthlyReview = (row: Row): MonthlyReview => ({
    id: String(row.id),
    month: String(row.month),
    notes: String(row.notes ?? ""),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at ? String(row.deleted_at) : undefined
  });

  private replaceInternal(data: AppData) {
    const prepared = this.ensureRecurringVersions({
      ...data,
      payees: data.payees ?? [],
      ...this.normalizeBudgets(data),
      monthlyReviews: data.monthlyReviews ?? []
    });
    this.validate(prepared);

    const write = this.db.transaction((nextData: AppData) => {
      this.clearData();
      this.insertData(nextData);
    });

    write(prepared);
  }

  private clearData() {
    this.db.exec(`
      DELETE FROM monthly_reviews;
      DELETE FROM reconciliation_records;
      DELETE FROM budgets;
      DELETE FROM budget_assignments;
      DELETE FROM budget_plans;
      DELETE FROM transfer_tags;
      DELETE FROM transfers;
      DELETE FROM transaction_tags;
      DELETE FROM transactions;
      DELETE FROM subscription_dismissals;
      DELETE FROM recurring_rule_tags;
      DELETE FROM allocation_rules;
      DELETE FROM recurring_rule_versions;
      DELETE FROM recurring_rules;
      DELETE FROM payees;
      DELETE FROM tags;
      DELETE FROM categories;
      DELETE FROM accounts;
      DELETE FROM app_settings;
      DELETE FROM app_metadata;
    `);
  }

  private insertData(data: AppData) {
    const timestamp = data.updatedAt || now();
    this.db.prepare("INSERT INTO app_metadata (key, value) VALUES ('schema_version', ?)").run(String(schemaVersion));
    this.db.prepare("INSERT INTO app_metadata (key, value) VALUES ('updated_at', ?)").run(timestamp);
    this.db
      .prepare(
        `INSERT INTO app_settings (
          id, accent, local_data_notice_dismissed, backup_location, password_protection_placeholder, encryption_placeholder, updated_at
        ) VALUES (1, @accent, @localDataNoticeDismissed, @backupLocation, @passwordProtectionPlaceholder, @encryptionPlaceholder, @updatedAt)`
      )
      .run({
        accent: data.settings.accent,
        localDataNoticeDismissed: boolToInt(data.settings.localDataNoticeDismissed),
        backupLocation: data.settings.backupLocation,
        passwordProtectionPlaceholder: boolToInt(data.settings.passwordProtectionPlaceholder),
        encryptionPlaceholder: boolToInt(data.settings.encryptionPlaceholder),
        updatedAt: timestamp
      });

    const insertAccount = this.db.prepare(
      `INSERT INTO accounts (id, name, type, starting_balance_cents, created_at, updated_at, archived, notes, deleted_at)
       VALUES (@id, @name, @type, @startingBalanceCents, @createdAt, @updatedAt, @archived, @notes, @deletedAt)`
    );
    for (const account of data.accounts) {
      insertAccount.run({
        id: account.id,
        name: account.name,
        type: account.type,
        startingBalanceCents: cents(account.startingBalance),
        createdAt: normalizeTimestamp(account.createdAt, timestamp),
        updatedAt: normalizeTimestamp(account.updatedAt, account.createdAt || timestamp),
        archived: boolToInt(account.archived),
        notes: account.notes || "",
        deletedAt: nullable(account.deletedAt)
      });
    }

    const insertCategory = this.db.prepare(
      `INSERT INTO categories (id, name, type, color, icon, created_at, updated_at, archived, deleted_at)
       VALUES (@id, @name, @type, @color, @icon, @createdAt, @updatedAt, @archived, @deletedAt)`
    );
    for (const category of data.categories) {
      insertCategory.run({
        id: category.id,
        name: category.name,
        type: category.type,
        color: category.color,
        icon: nullable(category.icon),
        createdAt: normalizeTimestamp(category.createdAt, timestamp),
        updatedAt: normalizeTimestamp(category.updatedAt, category.createdAt || timestamp),
        archived: boolToInt(category.archived),
        deletedAt: nullable(category.deletedAt)
      });
    }

    const insertTag = this.db.prepare(
      `INSERT INTO tags (id, name, color, created_at, updated_at, deleted_at)
       VALUES (@id, @name, @color, @createdAt, @updatedAt, @deletedAt)`
    );
    for (const tag of data.tags) {
      insertTag.run({
        id: tag.id,
        name: tag.name,
        color: nullable(tag.color),
        createdAt: normalizeTimestamp(tag.createdAt, timestamp),
        updatedAt: normalizeTimestamp(tag.updatedAt, tag.createdAt || timestamp),
        deletedAt: nullable(tag.deletedAt)
      });
    }

    const insertPayee = this.db.prepare("INSERT INTO payees (id, name, name_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
    for (const payee of data.payees) {
      insertPayee.run(payee.id, payee.name, nameKey(payee.name), payee.createdAt || timestamp, payee.updatedAt || timestamp);
    }

    const insertDismissal = this.db.prepare("INSERT INTO subscription_dismissals (id) VALUES (?)");
    for (const id of data.subscriptionDismissals ?? []) insertDismissal.run(id);

    const insertRecurringRule = this.db.prepare(
      `INSERT INTO recurring_rules (
        id, name, payee_id, transaction_type, amount_cents, frequency, custom_interval_days, start_date, end_date, account_id, category_id,
        notes, active, created_at, updated_at, deleted_at
      ) VALUES (
        @id, @name, @payeeId, @transactionType, @amountCents, @frequency, @customIntervalDays, @startDate, @endDate, @accountId, @categoryId,
        @notes, @active, @createdAt, @updatedAt, @deletedAt
      )`
    );
    const insertAllocation = this.db.prepare(
      `INSERT INTO allocation_rules (
        id, recurring_rule_id, destination_account_id, allocation_type, allocation_value, created_at, updated_at, deleted_at
      ) VALUES (@id, @recurringRuleId, @destinationAccountId, @allocationType, @allocationValue, @createdAt, @updatedAt, @deletedAt)`
    );
    const insertRecurringTag = this.db.prepare(
      "INSERT INTO recurring_rule_tags (recurring_rule_id, tag_id, position) VALUES (?, ?, ?)"
    );
    for (const rule of data.recurringRules) {
      insertRecurringRule.run({
        id: rule.id,
        name: rule.name,
        payeeId: nullable(rule.payeeId),
        transactionType: rule.transactionType,
        amountCents: cents(rule.amount),
        frequency: rule.frequency,
        customIntervalDays: rule.customIntervalDays ?? null,
        startDate: rule.startDate,
        endDate: nullable(rule.endDate),
        accountId: nullable(rule.accountId),
        categoryId: nullable(rule.categoryId),
        notes: rule.notes || "",
        active: boolToInt(rule.active),
        createdAt: normalizeTimestamp(rule.createdAt, timestamp),
        updatedAt: normalizeTimestamp(rule.updatedAt, rule.createdAt || timestamp),
        deletedAt: nullable(rule.deletedAt)
      });
      rule.allocationRules.forEach((allocation) => {
        insertAllocation.run({
          id: allocation.id,
          recurringRuleId: rule.id,
          destinationAccountId: allocation.destinationAccountId,
          allocationType: allocation.allocationType,
          allocationValue: allocation.allocationValue,
          createdAt: normalizeTimestamp(allocation.createdAt, rule.createdAt || timestamp),
          updatedAt: normalizeTimestamp(allocation.updatedAt, rule.updatedAt || rule.createdAt || timestamp),
          deletedAt: nullable(allocation.deletedAt)
        });
      });
      rule.tags.forEach((tagId, position) => insertRecurringTag.run(rule.id, tagId, position));
    }

    const insertVersion = this.db.prepare(
      `INSERT INTO recurring_rule_versions (
        id, recurring_rule_id, version_number, effective_from, amount_cents, transaction_type, frequency, custom_interval_days,
        start_date, end_date, account_id, category_id, allocation_snapshot_json, tags_snapshot_json, notes, active, created_at, replaced_at
      ) VALUES (
        @id, @recurringRuleId, @versionNumber, @effectiveFrom, @amountCents, @transactionType, @frequency, @customIntervalDays,
        @startDate, @endDate, @accountId, @categoryId, @allocationSnapshotJson, @tagsSnapshotJson, @notes, @active, @createdAt, @replacedAt
      )`
    );
    for (const version of data.recurringRuleVersions ?? []) {
      insertVersion.run({
        id: version.id,
        recurringRuleId: version.recurringRuleId,
        versionNumber: version.versionNumber,
        effectiveFrom: version.effectiveFrom,
        amountCents: cents(version.amount),
        transactionType: version.transactionType,
        frequency: version.frequency,
        customIntervalDays: version.customIntervalDays ?? null,
        startDate: version.startDate,
        endDate: nullable(version.endDate),
        accountId: nullable(version.accountId),
        categoryId: nullable(version.categoryId),
        allocationSnapshotJson: jsonArray(version.allocationRules),
        tagsSnapshotJson: jsonArray(version.tags),
        notes: version.notes || "",
        active: boolToInt(version.active),
        createdAt: normalizeTimestamp(version.createdAt, timestamp),
        replacedAt: nullable(version.replacedAt)
      });
    }

    const insertTransaction = this.db.prepare(
      `INSERT INTO transactions (
        id, date, type, account_id, amount_cents, category_id, payee_id, notes, tax_relevant, reviewed, reconciled,
        recurring_rule_id, recurring_rule_version_id, recurring_generated_at, source, income_source, deposit_group_id,
        deposit_group_total_cents, import_source, external_id, import_batch_id, created_at, updated_at, deleted_at
      ) VALUES (
        @id, @date, @type, @accountId, @amountCents, @categoryId, @payeeId, @notes, @taxRelevant, @reviewed, @reconciled,
        @recurringRuleId, @recurringRuleVersionId, @recurringGeneratedAt, @source, @incomeSource, @depositGroupId,
        @depositGroupTotalCents, @importSource, @externalId, @importBatchId, @createdAt, @updatedAt, @deletedAt
      )`
    );
    const insertTransactionTag = this.db.prepare("INSERT INTO transaction_tags (transaction_id, tag_id, position) VALUES (?, ?, ?)");
    for (const transaction of data.transactions) {
      insertTransaction.run({
        id: transaction.id,
        date: transaction.date,
        type: transaction.type,
        accountId: transaction.accountId,
        amountCents: cents(transaction.amount),
        categoryId: nullable(transaction.categoryId),
        payeeId: nullable(transaction.payeeId),
        notes: transaction.notes || "",
        taxRelevant: boolToInt(transaction.taxRelevant),
        reviewed: boolToInt(transaction.reviewed),
        reconciled: boolToInt(transaction.reconciled),
        recurringRuleId: nullable(transaction.recurringRuleId),
        recurringRuleVersionId: nullable(transaction.recurringRuleVersionId),
        recurringGeneratedAt: nullable(transaction.recurringGeneratedAt),
        source: transaction.source || (transaction.recurringRuleId ? "recurring" : "manual"),
        incomeSource: nullable(transaction.incomeSource),
        depositGroupId: nullable(transaction.depositGroupId),
        depositGroupTotalCents: transaction.depositGroupTotal === undefined ? null : cents(transaction.depositGroupTotal),
        importSource: nullable(transaction.importSource),
        externalId: nullable(transaction.externalId),
        importBatchId: nullable(transaction.importBatchId),
        createdAt: normalizeTimestamp(transaction.createdAt, timestamp),
        updatedAt: normalizeTimestamp(transaction.updatedAt, transaction.createdAt || timestamp),
        deletedAt: nullable(transaction.deletedAt)
      });
      transaction.tags.forEach((tagId, position) => insertTransactionTag.run(transaction.id, tagId, position));
    }

    const insertTransfer = this.db.prepare(
      `INSERT INTO transfers (id, date, source_account_id, destination_account_id, amount_cents, notes, status, created_at, updated_at, deleted_at)
       VALUES (@id, @date, @sourceAccountId, @destinationAccountId, @amountCents, @notes, @status, @createdAt, @updatedAt, @deletedAt)`
    );
    const insertTransferTag = this.db.prepare("INSERT INTO transfer_tags (transfer_id, tag_id, position) VALUES (?, ?, ?)");
    for (const transfer of data.transfers) {
      insertTransfer.run({
        id: transfer.id,
        date: transfer.date,
        sourceAccountId: transfer.sourceAccountId,
        destinationAccountId: transfer.destinationAccountId,
        amountCents: cents(transfer.amount),
        notes: transfer.notes || "",
        status: transfer.status,
        createdAt: normalizeTimestamp(transfer.createdAt, timestamp),
        updatedAt: normalizeTimestamp(transfer.updatedAt, transfer.createdAt || timestamp),
        deletedAt: nullable(transfer.deletedAt)
      });
      transfer.tags.forEach((tagId, position) => insertTransferTag.run(transfer.id, tagId, position));
    }

    this.insertBudgets(data, timestamp);

    const insertReconciliation = this.db.prepare(
      `INSERT INTO reconciliation_records (
        id, account_id, month, starting_balance_cents, calculated_ending_balance_cents, actual_ending_balance_cents,
        difference_cents, status, notes, created_at, updated_at, deleted_at
      ) VALUES (
        @id, @accountId, @month, @startingBalanceCents, @calculatedEndingBalanceCents, @actualEndingBalanceCents,
        @differenceCents, @status, @notes, @createdAt, @updatedAt, @deletedAt
      )`
    );
    for (const record of data.reconciliationRecords) {
      insertReconciliation.run({
        id: record.id,
        accountId: record.accountId,
        month: record.month,
        startingBalanceCents: cents(record.startingBalance),
        calculatedEndingBalanceCents: cents(record.calculatedEndingBalance),
        actualEndingBalanceCents: cents(record.actualEndingBalance),
        differenceCents: cents(record.difference),
        status: record.status,
        notes: record.notes || "",
        createdAt: normalizeTimestamp(record.createdAt, timestamp),
        updatedAt: normalizeTimestamp(record.updatedAt, record.createdAt || timestamp),
        deletedAt: nullable(record.deletedAt)
      });
    }

    const insertMonthlyReview = this.db.prepare(
      `INSERT INTO monthly_reviews (id, month, notes, created_at, updated_at, deleted_at)
       VALUES (@id, @month, @notes, @createdAt, @updatedAt, @deletedAt)`
    );
    for (const review of data.monthlyReviews ?? []) {
      insertMonthlyReview.run({
        id: review.id,
        month: review.month,
        notes: review.notes || "",
        createdAt: normalizeTimestamp(review.createdAt, timestamp),
        updatedAt: normalizeTimestamp(review.updatedAt, review.createdAt || timestamp),
        deletedAt: nullable(review.deletedAt)
      });
    }
  }

  private insertBudgets(data: BudgetData, timestamp: string) {
    const insertPlan = this.db.prepare("INSERT INTO budget_plans (id, name) VALUES (?, ?)");
    for (const plan of data.budgetPlans ?? []) insertPlan.run(plan.id, plan.name);
    const insertAssignment = this.db.prepare("INSERT INTO budget_assignments (period, kind, plan_id) VALUES (?, ?, ?)");
    for (const { period, kind, planId } of data.budgetAssignments ?? []) insertAssignment.run(period, kind, planId);

    const insertBudget = this.db.prepare(
      `INSERT INTO budgets (id, scope, category_id, account_id, plan_id, amount_cents, notes, active, created_at, updated_at, deleted_at)
       VALUES (@id, @scope, @categoryId, @accountId, @planId, @amountCents, @notes, @active, @createdAt, @updatedAt, @deletedAt)`
    );
    for (const budget of data.budgets) {
      insertBudget.run({
        id: budget.id,
        scope: budget.scope,
        categoryId: nullable(budget.categoryId),
        accountId: nullable(budget.accountId),
        planId: budget.planId,
        amountCents: cents(budget.amount),
        notes: budget.notes || "",
        active: boolToInt(budget.active),
        createdAt: normalizeTimestamp(budget.createdAt, timestamp),
        updatedAt: normalizeTimestamp(budget.updatedAt, budget.createdAt || timestamp),
        deletedAt: nullable(budget.deletedAt)
      });
    }
  }

  private normalizeBudgets(data: BudgetData): BudgetData {
    const budgetPlans = [...(data.budgetPlans ?? [])];
    const budgetAssignments = [...(data.budgetAssignments ?? [])];
    const budgets = data.budgets.map(({ period, ...budget }) => {
      const scope = budget.scope ?? (budget.accountId ? "account" : "category");
      if (budget.planId !== undefined) return { ...budget, scope };
      if (!isBudgetMonth(period)) throw new Error(`Budget ${budget.id} needs a plan or a valid legacy month.`);
      const planId = `legacy-${period}`;
      if (!budgetPlans.some((plan) => plan.id === planId)) {
        const name = new Date(`${period}-01T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
        budgetPlans.push({ id: planId, name });
      }
      // Deleted-only periods must not mask a future default.
      if (!budget.deletedAt && !budgetAssignments.some((a) => a.kind === "override" && a.period === period && a.planId === planId)) {
        budgetAssignments.push({ period, kind: "override", planId });
      }
      return { ...budget, scope, planId };
    });
    return { budgets, budgetPlans, budgetAssignments };
  }

  private ensureRecurringVersions(data: AppData): AppData {
    const next = structuredClone(data);
    const versions = [...(next.recurringRuleVersions ?? [])];
    for (const rule of next.recurringRules) {
      if (!versions.some((version) => version.recurringRuleId === rule.id)) {
        versions.push(versionFromRule(rule, 1, rule.createdAt || next.updatedAt || now()));
      }
    }
    next.recurringRuleVersions = versions;
    return next;
  }

  private reconcileRecurringVersions(previous: AppData, next: AppData) {
    const timestamp = next.updatedAt || now();
    const previousVersions = structuredClone(previous.recurringRuleVersions ?? []);
    const versions = previousVersions.filter((version) => next.recurringRules.some((rule) => rule.id === version.recurringRuleId));

    for (const rule of next.recurringRules) {
      const ruleVersions = versions
        .filter((version) => version.recurringRuleId === rule.id)
        .sort((a, b) => a.versionNumber - b.versionNumber);
      const latest = ruleVersions[ruleVersions.length - 1];
      if (!latest) {
        versions.push(versionFromRule(rule, 1, rule.createdAt || timestamp));
        continue;
      }

      const latestAsRule: RecurringRule = {
        id: rule.id,
        name: rule.name,
        transactionType: latest.transactionType,
        amount: latest.amount,
        frequency: latest.frequency,
        customIntervalDays: latest.customIntervalDays,
        startDate: latest.startDate,
        endDate: latest.endDate,
        accountId: latest.accountId,
        allocationRules: latest.allocationRules,
        categoryId: latest.categoryId,
        tags: latest.tags,
        notes: latest.notes,
        active: latest.active,
        createdAt: latest.createdAt,
        updatedAt: latest.createdAt
      };
      if (recurringSnapshot(rule) !== recurringSnapshot(latestAsRule)) {
        latest.replacedAt = latest.replacedAt || timestamp;
        versions.push(versionFromRule(rule, latest.versionNumber + 1, timestamp));
      }
    }

    return versions;
  }

  private validate(data: AppData) {
    const errors: string[] = [];
    if (!Array.isArray(data.payees) || data.payees.some(p => typeof p?.id !== "string" || !p.id || typeof p.name !== "string" || !p.name.trim())) {
      throw new Error("Each payee needs an id and name.");
    }
    const payeeIds = new Set(data.payees.map(p => p.id));
    assertUnique(errors, "Payees", data.payees.map(p => p.id));
    assertUnique(errors, "Payee names", data.payees.map(p => nameKey(p.name)));
    const accountIds = new Set(data.accounts.map((account) => account.id));
    const categoryIds = new Set(data.categories.map((category) => category.id));
    const tagIds = new Set(data.tags.map((tag) => tag.id));
    const recurringRuleIds = new Set(data.recurringRules.map((rule) => rule.id));
    const recurringVersionIds = new Set((data.recurringRuleVersions ?? []).map((version) => version.id));

    assertUnique(errors, "Accounts", data.accounts.map((account) => account.id));
    assertUnique(errors, "Categories", data.categories.map((category) => category.id));
    assertUnique(errors, "Tags", data.tags.map((tag) => tag.id));
    assertUnique(errors, "Transactions", data.transactions.map((transaction) => transaction.id));
    assertUnique(errors, "Transfers", data.transfers.map((transfer) => transfer.id));
    assertUnique(errors, "Budgets", data.budgets.map((budget) => budget.id));
    assertUnique(errors, "Recurring rules", data.recurringRules.map((rule) => rule.id));
    const dismissals = data.subscriptionDismissals ?? [];
    if (!Array.isArray(dismissals) || dismissals.some((id) => typeof id !== "string" || !/^\d{4}-(0[1-9]|1[0-2]):(add|remove|price):.+$/.test(id))) {
      throw new Error("Invalid subscription dismissal.");
    }
    assertUnique(errors, "Subscription dismissals", dismissals);
    assertUnique(errors, "Reconciliations", data.reconciliationRecords.map((record) => record.id));
    assertUnique(errors, "Monthly reviews", (data.monthlyReviews ?? []).map((review) => review.id));

    assertEnum(errors, "Settings accent", data.settings.accent, accents);

    const activeImportIdentities = data.transactions
      .filter((transaction) => !transaction.deletedAt && transaction.importSource?.trim() && transaction.externalId?.trim())
      .map((transaction) => `${transaction.accountId}|${transaction.importSource?.trim().toLowerCase()}|${transaction.externalId?.trim()}`);
    assertUnique(errors, "Transaction import identities", activeImportIdentities);

    for (const account of data.accounts) {
      if (!account.id) errors.push("Every account must have an id.");
      if (!account.name?.trim()) errors.push(`Account ${account.id} must have a name.`);
      assertEnum(errors, `Account ${account.id} type`, account.type, accountTypes);
      if (!Number.isFinite(account.startingBalance)) errors.push(`Account ${account.id} starting balance must be finite.`);
    }

    for (const category of data.categories) {
      if (!category.name?.trim()) errors.push(`Category ${category.id} must have a name.`);
      assertEnum(errors, `Category ${category.id} type`, category.type, categoryTypes);
    }

    for (const tag of data.tags) {
      if (!tag.name?.trim()) errors.push(`Tag ${tag.id} must have a name.`);
    }

    for (const transaction of data.transactions) {
      if (transaction.payeeId && (!payeeIds.has(transaction.payeeId) || !supportsPayee(transaction.type))) {
        errors.push(`Transaction ${transaction.id} has an invalid payee.`);
      }
      assertDate(errors, `Transaction ${transaction.id} date`, transaction.date);
      assertEnum(errors, `Transaction ${transaction.id} type`, transaction.type, transactionTypes);
      if (!accountIds.has(transaction.accountId)) errors.push(`Transaction ${transaction.id} references missing account ${transaction.accountId}.`);
      if (transaction.categoryId && !categoryIds.has(transaction.categoryId)) {
        errors.push(`Transaction ${transaction.id} references missing category ${transaction.categoryId}.`);
      }
      if (!Number.isFinite(transaction.amount) || transaction.amount === 0) errors.push(`Transaction ${transaction.id} amount must be non-zero.`);
      if (transaction.type !== "adjustment" && transaction.amount <= 0) {
        errors.push(`Transaction ${transaction.id} amount must be positive unless it is an adjustment.`);
      }
      if (transaction.incomeSource !== undefined && typeof transaction.incomeSource !== "string") {
        errors.push(`Transaction ${transaction.id} income source must be text.`);
      }
      if (transaction.depositGroupId && transaction.type !== "income") {
        errors.push(`Transaction ${transaction.id} deposit group can only be used with income transactions.`);
      }
      if (transaction.depositGroupTotal !== undefined && (!Number.isFinite(transaction.depositGroupTotal) || transaction.depositGroupTotal <= 0)) {
        errors.push(`Transaction ${transaction.id} deposit group total must be positive.`);
      }
      if (transaction.depositGroupTotal !== undefined && !transaction.depositGroupId?.trim()) {
        errors.push(`Transaction ${transaction.id} with a deposit group total must have a deposit group id.`);
      }
      if (transaction.recurringRuleId && !recurringRuleIds.has(transaction.recurringRuleId)) {
        errors.push(`Transaction ${transaction.id} references missing recurring rule ${transaction.recurringRuleId}.`);
      }
      if (transaction.recurringRuleVersionId && !recurringVersionIds.has(transaction.recurringRuleVersionId)) {
        errors.push(`Transaction ${transaction.id} references missing recurring rule version ${transaction.recurringRuleVersionId}.`);
      }
      if (transaction.source) assertEnum(errors, `Transaction ${transaction.id} source`, transaction.source, transactionSources);
      if (transaction.externalId?.trim() && !transaction.importSource?.trim()) {
        errors.push(`Transaction ${transaction.id} with an external id must have an import source.`);
      }
      for (const tagId of transaction.tags) {
        if (!tagIds.has(tagId)) errors.push(`Transaction ${transaction.id} references missing tag ${tagId}.`);
      }
    }

    for (const transfer of data.transfers) {
      assertDate(errors, `Transfer ${transfer.id} date`, transfer.date);
      if (!accountIds.has(transfer.sourceAccountId)) errors.push(`Transfer ${transfer.id} references missing source account.`);
      if (!accountIds.has(transfer.destinationAccountId)) errors.push(`Transfer ${transfer.id} references missing destination account.`);
      if (transfer.sourceAccountId === transfer.destinationAccountId) errors.push(`Transfer ${transfer.id} source and destination must differ.`);
      if (!Number.isFinite(transfer.amount) || transfer.amount <= 0) errors.push(`Transfer ${transfer.id} amount must be positive.`);
      assertEnum(errors, `Transfer ${transfer.id} status`, transfer.status, transferStatuses);
      for (const tagId of transfer.tags) {
        if (!tagIds.has(tagId)) errors.push(`Transfer ${transfer.id} references missing tag ${tagId}.`);
      }
    }

    const plans = data.budgetPlans ?? [];
    if (plans.some((p) => typeof p?.id !== "string" || !p.id.trim() || typeof p.name !== "string" || !p.name.trim())) {
      throw new Error("Each budget plan needs an id and name.");
    }
    const planIds = new Set(plans.map((plan) => plan.id));
    assertUnique(errors, "Budget plans", plans.map((plan) => plan.id));
    if (new Set(plans.map((plan) => nameKey(plan.name))).size !== plans.length) {
      errors.push("Budget names must be unique.");
    }
    const assignments = data.budgetAssignments ?? [];
    assertUnique(errors, "Budget assignments", assignments.map((a) => `${a.kind}:${a.period}`));
    for (const assignment of assignments) {
      if (!isBudgetMonth(assignment.period)) errors.push("Budget assignment must specify a month (YYYY-MM).");
      assertEnum(errors, "Budget assignment kind", assignment.kind, ["default", "override"]);
      if (!planIds.has(assignment.planId)) errors.push("Budget assignment references a missing plan.");
    }

    const budgetKeys = new Set<string>();
    for (const budget of data.budgets) {
      if (!budget.planId || !planIds.has(budget.planId)) errors.push(`Budget ${budget.id} references a missing plan.`);
      const scope = budget.scope || (budget.accountId ? "account" : "category");
      if (scope !== "category" && scope !== "account") errors.push(`Budget ${budget.id} scope must be category or account.`);
      if (scope === "category") {
        if (!budget.categoryId) errors.push(`Budget ${budget.id} needs a category.`);
        if (budget.categoryId && !categoryIds.has(budget.categoryId)) errors.push(`Budget ${budget.id} references missing category ${budget.categoryId}.`);
        if (budget.accountId) errors.push(`Budget ${budget.id} cannot have both category and account scope.`);
      }
      if (scope === "account") {
        if (!budget.accountId) errors.push(`Budget ${budget.id} needs an account.`);
        if (budget.accountId && !accountIds.has(budget.accountId)) errors.push(`Budget ${budget.id} references missing account ${budget.accountId}.`);
        if (budget.categoryId) errors.push(`Budget ${budget.id} cannot have both account and category scope.`);
      }
      if (!Number.isFinite(budget.amount) || budget.amount < 0) errors.push(`Budget ${budget.id} amount must be zero or positive.`);
      const key = JSON.stringify([budget.planId, scope, scope === "account" ? budget.accountId : budget.categoryId]);
      if (!budget.deletedAt) {
        if (budgetKeys.has(key)) errors.push(`This ${scope} already has a limit in the selected budget.`);
        budgetKeys.add(key);
      }
    }

    for (const rule of data.recurringRules) {
      if (!rule.name?.trim()) errors.push(`Recurring rule ${rule.id} must have a name.`);
      if (rule.payeeId && (!payeeIds.has(rule.payeeId) || rule.transactionType !== "expense")) {
        errors.push(`Recurring rule ${rule.id} has an invalid payee.`);
      }
      assertEnum(errors, `Recurring rule ${rule.id} transaction type`, rule.transactionType, transactionTypes);
      assertEnum(errors, `Recurring rule ${rule.id} frequency`, rule.frequency, frequencies);
      assertDate(errors, `Recurring rule ${rule.id} start date`, rule.startDate);
      if (rule.endDate) assertDate(errors, `Recurring rule ${rule.id} end date`, rule.endDate);
      if (!Number.isFinite(rule.amount) || rule.amount === 0) errors.push(`Recurring rule ${rule.id} amount must be non-zero.`);
      if (rule.transactionType !== "adjustment" && rule.amount <= 0) errors.push(`Recurring rule ${rule.id} amount must be positive unless it is an adjustment.`);
      if (rule.accountId && !accountIds.has(rule.accountId)) errors.push(`Recurring rule ${rule.id} references missing account ${rule.accountId}.`);
      if (!rule.accountId && rule.allocationRules.length === 0) errors.push(`Recurring rule ${rule.id} needs an account or allocation rules.`);
      if (rule.categoryId && !categoryIds.has(rule.categoryId)) errors.push(`Recurring rule ${rule.id} references missing category ${rule.categoryId}.`);
      if (rule.frequency === "custom" && (!rule.customIntervalDays || rule.customIntervalDays <= 0)) {
        errors.push(`Recurring rule ${rule.id} custom interval must be positive.`);
      }
      for (const tagId of rule.tags) {
        if (!tagIds.has(tagId)) errors.push(`Recurring rule ${rule.id} references missing tag ${tagId}.`);
      }
      const percentTotal = rule.allocationRules
        .filter((allocation) => allocation.allocationType === "percentage" && !allocation.deletedAt)
        .reduce((sum, allocation) => sum + Number(allocation.allocationValue), 0);
      if (percentTotal > 100.0001) errors.push(`Recurring rule ${rule.id} percentage allocations cannot exceed 100%.`);
      for (const allocation of rule.allocationRules) {
        if (!accountIds.has(allocation.destinationAccountId)) {
          errors.push(`Allocation ${allocation.id} references missing destination account ${allocation.destinationAccountId}.`);
        }
        assertEnum(errors, `Allocation ${allocation.id} type`, allocation.allocationType, allocationTypes);
        if (!Number.isFinite(allocation.allocationValue) || allocation.allocationValue <= 0) {
          errors.push(`Allocation ${allocation.id} value must be positive.`);
        }
        if (allocation.allocationType === "percentage" && allocation.allocationValue > 100) {
          errors.push(`Allocation ${allocation.id} percentage cannot exceed 100%.`);
        }
      }
    }

    for (const version of data.recurringRuleVersions ?? []) {
      if (!recurringRuleIds.has(version.recurringRuleId)) {
        errors.push(`Recurring rule version ${version.id} references missing recurring rule ${version.recurringRuleId}.`);
      }
      if (version.versionNumber <= 0) errors.push(`Recurring rule version ${version.id} needs a positive version number.`);
      assertDate(errors, `Recurring rule version ${version.id} start date`, version.startDate);
      assertEnum(errors, `Recurring rule version ${version.id} transaction type`, version.transactionType, transactionTypes);
      assertEnum(errors, `Recurring rule version ${version.id} frequency`, version.frequency, frequencies);
    }

    const reconciliationKeys = new Set<string>();
    for (const record of data.reconciliationRecords) {
      if (!accountIds.has(record.accountId)) errors.push(`Reconciliation ${record.id} references missing account ${record.accountId}.`);
      assertMonth(errors, `Reconciliation ${record.id} month`, record.month);
      assertEnum(errors, `Reconciliation ${record.id} status`, record.status, reconciliationStatuses);
      const expectedDifference = cents(record.actualEndingBalance) - cents(record.calculatedEndingBalance);
      if (cents(record.difference) !== expectedDifference) errors.push(`Reconciliation ${record.id} difference does not match actual minus calculated.`);
      const key = `${record.accountId}:${record.month}`;
      if (!record.deletedAt) {
        if (reconciliationKeys.has(key)) errors.push(`Account ${record.accountId} already has a reconciliation for ${record.month}.`);
        reconciliationKeys.add(key);
      }
    }

    const monthlyReviewKeys = new Set<string>();
    for (const review of data.monthlyReviews ?? []) {
      if (!review.id) errors.push("Every monthly review must have an id.");
      assertMonth(errors, `Monthly review ${review.id} month`, review.month);
      if (typeof review.notes !== "string") errors.push(`Monthly review ${review.id} notes must be text.`);
      if (!review.deletedAt) {
        if (monthlyReviewKeys.has(review.month)) errors.push(`Monthly review already exists for ${review.month}.`);
        monthlyReviewKeys.add(review.month);
      }
    }

    if (errors.length) {
      throw new Error(`Data validation failed: ${errors.join(" ")}`);
    }
  }
}

export const store = new LocalStore();
