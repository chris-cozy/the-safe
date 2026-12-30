import Database from "better-sqlite3";
import { assignPayee, mergePayees, resolvePayee, savePayee } from "../server/payees";
import { removeRecurringRule } from "../server/recurringRules";
import { existsSync, mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppData } from "../src/shared/types";

describe("SQLite local store", () => {
  let originalDataDir: string | undefined;
  let originalDatabasePath: string | undefined;
  let tempDir: string;
  let dbPath: string;

  beforeEach(() => {
    originalDataDir = process.env.DATA_DIR;
    originalDatabasePath = process.env.DATABASE_PATH;
    tempDir = mkdtempSync(path.join(tmpdir(), "the-safe-store-"));
    dbPath = path.join(tempDir, "the-safe.db");
    process.env.DATA_DIR = tempDir;
    process.env.DATABASE_PATH = dbPath;
    vi.resetModules();
  });

  afterEach(() => {
    if (originalDataDir === undefined) {
      delete process.env.DATA_DIR;
    } else {
      process.env.DATA_DIR = originalDataDir;
    }
    if (originalDatabasePath === undefined) {
      delete process.env.DATABASE_PATH;
    } else {
      process.env.DATABASE_PATH = originalDatabasePath;
    }
    vi.resetModules();
  });

  it("creates a seeded SQLite database with normalized recurring versions", async () => {
    const { store } = await import("../server/store");
    const data = store.get();

    expect(existsSync(dbPath)).toBe(true);
    expect(data.accounts.length).toBe(5);
    expect(data.transactions.length).toBeGreaterThan(0);
    expect(data.recurringRules.length).toBeGreaterThan(0);
    expect(data.recurringRuleVersions?.length).toBe(data.recurringRules.length);
  });

  it("soft deletes transactions from active reads while preserving them for backup reads", async () => {
    const { store } = await import("../server/store");
    const transactionId = store.get().transactions[0].id;

    store.update((draft) => {
      const transaction = draft.transactions.find((item) => item.id === transactionId);
      if (!transaction) throw new Error("Expected seeded transaction.");
      transaction.deletedAt = "2026-06-24T00:00:00.000Z";
    });

    expect(store.get().transactions.some((transaction) => transaction.id === transactionId)).toBe(false);
    expect(store.get({ includeDeleted: true }).transactions.find((transaction) => transaction.id === transactionId)?.deletedAt).toBe(
      "2026-06-24T00:00:00.000Z"
    );
  });

  it("rejects invalid transfer links before SQLite writes", async () => {
    const { store } = await import("../server/store");
    const accountId = store.get().accounts[0].id;

    expect(() =>
      store.update((draft) => {
        draft.transfers.push({
          id: "bad-transfer",
          date: "2026-06-24",
          sourceAccountId: accountId,
          destinationAccountId: accountId,
          amount: 25,
          notes: "Invalid self transfer",
          tags: [],
          status: "posted",
          createdAt: "2026-06-24T00:00:00.000Z",
          updatedAt: "2026-06-24T00:00:00.000Z"
        });
      })
    ).toThrow(/source and destination must differ/);
  });

  it("persists imported transaction identities and rejects duplicate active identities", async () => {
    const { store } = await import("../server/store");
    const accountId = store.get().accounts[0].id;

    store.update((draft) => {
      draft.transactions.push({
        id: "imported-transaction",
        date: "2026-06-24",
        type: "expense",
        accountId,
        amount: 12.34,
        tags: [],
        notes: "Imported row",
        taxRelevant: false,
        reviewed: false,
        reconciled: false,
        source: "import",
        importSource: "notion:bills",
        externalId: "notion-v1:bills:2026-06-24:imported-row:12.34:001",
        createdAt: "2026-06-24T00:00:00.000Z",
        updatedAt: "2026-06-24T00:00:00.000Z"
      });
    });

    const imported = store.get().transactions.find((transaction) => transaction.id === "imported-transaction");
    expect(imported?.importSource).toBe("notion:bills");
    expect(imported?.externalId).toBe("notion-v1:bills:2026-06-24:imported-row:12.34:001");

    expect(() =>
      store.update((draft) => {
        draft.transactions.push({
          id: "duplicate-imported-transaction",
          date: "2026-06-24",
          type: "expense",
          accountId,
          amount: 12.34,
          tags: [],
          notes: "Imported row again",
          taxRelevant: false,
          reviewed: false,
          reconciled: false,
          source: "import",
          importSource: "NOTION:BILLS",
          externalId: "notion-v1:bills:2026-06-24:imported-row:12.34:001",
          createdAt: "2026-06-24T00:00:00.000Z",
          updatedAt: "2026-06-24T00:00:00.000Z"
        });
      })
    ).toThrow(/Transaction import identities/);
  });

  it("persists income source and deposit group metadata", async () => {
    const { store } = await import("../server/store");
    const accountId = store.get().accounts[0].id;

    store.update((draft) => {
      draft.transactions.push({
        id: "split-deposit-row",
        date: "2026-06-24",
        type: "income",
        accountId,
        amount: 400,
        tags: [],
        notes: "Contract payout",
        taxRelevant: true,
        reviewed: false,
        reconciled: false,
        source: "manual",
        incomeSource: "Studio Client",
        depositGroupId: "deposit-group-1",
        depositGroupTotal: 1000,
        createdAt: "2026-06-24T00:00:00.000Z",
        updatedAt: "2026-06-24T00:00:00.000Z"
      });
    });

    const transaction = store.get().transactions.find((item) => item.id === "split-deposit-row");
    expect(transaction?.incomeSource).toBe("Studio Client");
    expect(transaction?.depositGroupId).toBe("deposit-group-1");
    expect(transaction?.depositGroupTotal).toBe(1000);
  });

  it("persists monthly reviews and rejects duplicate active review months", async () => {
    const { store } = await import("../server/store");

    store.update((draft) => {
      draft.monthlyReviews.push({
        id: "review-may",
        month: "2026-05",
        notes: "Higher food spend from guests.",
        createdAt: "2026-06-24T00:00:00.000Z",
        updatedAt: "2026-06-24T00:00:00.000Z"
      });
    });

    expect(store.get().monthlyReviews.find((review) => review.id === "review-may")?.notes).toBe("Higher food spend from guests.");

    expect(() =>
      store.update((draft) => {
        draft.monthlyReviews.push({
          id: "review-may-duplicate",
          month: "2026-05",
          notes: "Duplicate active note.",
          createdAt: "2026-06-25T00:00:00.000Z",
          updatedAt: "2026-06-25T00:00:00.000Z"
        });
      })
    ).toThrow(/Monthly review already exists for 2026-05/);
  });

  it("persists account-scoped budgets and rejects duplicate active account budgets", async () => {
    const { store } = await import("../server/store");
    const accountId = store.get().accounts[0].id;
    const planId = store.get().budgetPlans![0].id;

    store.update((draft) => {
      draft.budgets.push({
        id: "budget-account",
        scope: "account",
        accountId,
        planId,
        amount: 500,
        notes: "Whole account budget",
        active: true,
        createdAt: "2026-06-24T00:00:00.000Z",
        updatedAt: "2026-06-24T00:00:00.000Z"
      });
    });

    const budget = store.get().budgets.find((item) => item.id === "budget-account");
    expect(budget).toMatchObject({ scope: "account", accountId, amount: 500, notes: "Whole account budget" });
    expect(budget?.categoryId).toBeUndefined();

    expect(() =>
      store.update((draft) => {
        draft.budgets.push({
          id: "budget-account-duplicate",
          scope: "account",
          accountId,
          planId,
          amount: 300,
          notes: "",
          active: true,
          createdAt: "2026-06-24T00:00:00.000Z",
          updatedAt: "2026-06-24T00:00:00.000Z"
        });
      })
    ).toThrow(/already has a limit/);
  });

  it("restores legacy category budgets without an explicit scope", async () => {
    const { store } = await import("../server/store");
    const backup = store.get({ includeDeleted: true }) as Partial<AppData>;
    delete backup.budgetPlans;
    delete backup.budgetAssignments;
    backup.budgets = [
      {
        id: "legacy-budget",
        categoryId: backup.categories?.[0]?.id,
        period: "2026-06",
        amount: 125,
        notes: "Legacy budget",
        active: true
      } as AppData["budgets"][number]
    ];

    const restored = store.replace(backup as AppData);

    const planId = restored.budgetPlans![0].id;
    expect(restored.budgets[0]).toMatchObject({ id: "legacy-budget", scope: "category", categoryId: backup.categories?.[0]?.id, planId });
    expect(restored.budgetAssignments).toEqual([{ kind: "override", period: "2026-06", planId }]);
  });

  it("upgrades version 6 monthly limits without extending them or reviving deleted entries", async () => {
    const { store, LocalStore } = await import("../server/store");
    const before = store.get();
    const db = new Database(dbPath);
    db.exec(`
      DROP TABLE budgets;
      DROP TABLE budget_assignments;
      DROP TABLE budget_plans;
      CREATE TABLE budgets (
        id TEXT PRIMARY KEY, scope TEXT, category_id TEXT, account_id TEXT, period TEXT,
        amount_cents INTEGER, notes TEXT, active INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT
      );
      UPDATE schema_migrations SET version=6 WHERE version=8;
      UPDATE app_metadata SET value='6' WHERE key='schema_version';
    `);
    const insert = db.prepare("INSERT INTO budgets VALUES (?, ?, ?, ?, ?, ?, 'Limit', ?, '2026-06-01', '2026-06-03', ?)");
    insert.run("food", "category", before.categories[0].id, null, "2026-06", 12345, 1, null);
    insert.run("card", "account", null, before.accounts[0].id, "2026-06", 40000, 0, null);
    insert.run("later", "category", before.categories[0].id, null, "2026-07", 15000, 1, null);
    insert.run("old", "category", before.categories[0].id, null, "2026-05", 10000, 1, "2026-06-03");
    db.close();

    const migrated = new LocalStore();
    const active = migrated.get();
    expect(active.transactions).toEqual(before.transactions);
    expect(active.budgets).toHaveLength(3);
    const june = active.budgets.find((b) => b.id === "food")!;
    const july = active.budgets.find((b) => b.id === "later")!;
    expect(june).toMatchObject({ amount: 123.45, active: true, notes: "Limit", createdAt: "2026-06-01", updatedAt: "2026-06-03" });
    expect(active.budgets.find((b) => b.id === "card")).toMatchObject({ planId: june.planId, scope: "account", active: false });
    expect(june.planId).not.toBe(july.planId);
    expect(active.budgetAssignments).toEqual([
      { period: "2026-06", kind: "override", planId: june.planId },
      { period: "2026-07", kind: "override", planId: july.planId }
    ]);
    const backup = migrated.get({ includeDeleted: true });
    expect(backup.budgets.find((b) => b.id === "old")?.deletedAt).toBe("2026-06-03");
    expect(new LocalStore().get({ includeDeleted: true })).toEqual(backup);
  });

  it("round-trips shared limits, effective defaults and overrides through backup and restore", async () => {
    const { store } = await import("../server/store");
    const data = store.update((draft) => {
      const limit = draft.budgets[0];
      draft.budgetPlans!.push({ id: "travel", name: "Travel" });
      draft.budgets.push({ ...limit, planId: "travel", id: "second", amount: 200 });
      draft.budgetAssignments = [
        { period: "2026-06", kind: "default", planId: limit.planId! },
        { period: "2026-06", kind: "override", planId: "travel" },
        { period: "2026-08", kind: "default", planId: "travel" }
      ];
    });
    expect(store.clear().budgetPlans).toEqual([]);
    const restored = store.replace(data);
    expect(restored.budgetAssignments).toEqual(data.budgetAssignments);
    expect(restored.budgetPlans).toEqual(data.budgetPlans);
    expect(restored.budgets).toEqual(data.budgets);
  });

  it("rejects invalid plan and assignment references atomically", async () => {
    const { store } = await import("../server/store");
    const before = store.get();
    const plan = before.budgetPlans![0];
    const assignment = before.budgetAssignments![0];
    expect(() => store.replace({ ...before, budgetPlans: [plan, { id: "other", name: " " + plan.name.toUpperCase() }] })).toThrow(/names/);
    expect(() => store.replace({ ...before, budgetPlans: [{ ...plan, name: " " }] })).toThrow(/name/);
    expect(() => store.replace({ ...before, budgetAssignments: [assignment, assignment] })).toThrow(/duplicate/);
    expect(() => store.replace({ ...before, budgetAssignments: [{ ...assignment, period: "2026-13" }] })).toThrow(/month/);
    expect(() => store.replace({ ...before, budgetAssignments: [{ ...assignment, planId: "missing" }] })).toThrow(/missing plan/);
    expect(() => store.replace({ ...before, budgets: [{ ...before.budgets[0], planId: "missing" }] })).toThrow(/missing plan/);
    expect(store.get()).toEqual(before);
  });

  it("restores monthly reviews from backups", async () => {
    const { store } = await import("../server/store");
    const backup = store.get({ includeDeleted: true });
    backup.monthlyReviews = [
      {
        id: "review-april",
        month: "2026-04",
        notes: "Tax and travel month.",
        createdAt: "2026-06-24T00:00:00.000Z",
        updatedAt: "2026-06-24T00:00:00.000Z"
      }
    ];

    const restored = store.replace(backup);

    expect(restored.monthlyReviews).toHaveLength(1);
    expect(restored.monthlyReviews[0]).toMatchObject({ month: "2026-04", notes: "Tax and travel month." });
  });

  it("loads older backups without monthly reviews as an empty review list", async () => {
    const { store } = await import("../server/store");
    const legacyBackup = store.get({ includeDeleted: true }) as Partial<AppData>;
    delete legacyBackup.monthlyReviews;

    const restored = store.replace(legacyBackup as AppData);

    expect(restored.monthlyReviews).toEqual([]);
  });

  it.each([true, false])("deletes a rule with active=%s while preserving its transactions and history", async (active) => {
    const { store, LocalStore } = await import("../server/store");
    const before = store.get();
    const transaction = before.transactions.find((entry) => entry.recurringRuleId)!;
    const id = transaction.recurringRuleId!;
    const version = before.recurringRuleVersions!.find((entry) => entry.recurringRuleId === id)!;
    if (!active) {
      const disabled = store.update((draft) => removeRecurringRule(draft, id, "disable"));
      expect(disabled.recurringRules.find((rule) => rule.id === id)).toMatchObject({ active: false, deletedAt: undefined });
    }

    const result = store.update((draft) => removeRecurringRule(draft, id, "delete"));
    expect(result.recurringRules).toEqual(before.recurringRules.filter((rule) => rule.id !== id));
    expect(result.transactions).toEqual(before.transactions);
    expect(new LocalStore().get().recurringRules).toEqual(result.recurringRules);
    expect(() => store.update((draft) => removeRecurringRule(draft, id, "delete"))).toThrow(/not found/);

    const backup = store.get({ includeDeleted: true });
    expect(backup.recurringRules.find((rule) => rule.id === id)).toMatchObject({ active: false, deletedAt: expect.any(String) });
    expect(backup.recurringRuleVersions!.find((entry) => entry.id === version.id)?.amount).toBe(version.amount);
    const restored = store.replace(backup);
    expect(restored.recurringRules).toEqual(result.recurringRules);
    expect(restored.transactions).toEqual(before.transactions);
  });

  it("creates a new recurring version when a rule changes", async () => {
    const { store } = await import("../server/store");
    const ruleId = store.get().recurringRules[0].id;

    store.update((draft) => {
      const rule = draft.recurringRules.find((item) => item.id === ruleId);
      if (!rule) throw new Error("Expected seeded recurring rule.");
      rule.amount += 100;
      rule.updatedAt = "2026-06-24T00:00:00.000Z";
    });

    const versions =
      store.get({ includeDeleted: true }).recurringRuleVersions?.filter((version) => version.recurringRuleId === ruleId) ?? [];
    expect(versions).toHaveLength(2);
    expect(versions[0].replacedAt).toBeTruthy();
    expect(versions[1].amount).toBe(versions[0].amount + 100);
  });

  it("upgrades version 7 in place and preserves subscription decisions and payee links through backup and merge", async () => {
    const { store, LocalStore } = await import("../server/store");
    const before = store.get({ includeDeleted: true });
    const db = new Database(dbPath);
    db.exec(`
      ALTER TABLE recurring_rules DROP COLUMN payee_id;
      DROP TABLE subscription_dismissals;
      UPDATE schema_migrations SET version=7 WHERE version=8;
      UPDATE app_metadata SET value='7' WHERE key='schema_version';
    `);
    db.close();
    const migrated = new LocalStore();
    expect(migrated.get({ includeDeleted: true })).toEqual(before);

    const ruleId = before.recurringRules.find((rule) => rule.transactionType === "expense")!.id;
    const saved = migrated.update((draft) => {
      draft.recurringRules.find((rule) => rule.id === ruleId)!.payeeId = savePayee(draft, "Storage");
      draft.subscriptionDismissals = [`2026-10:remove:${ruleId}`];
    });
    const merged = migrated.update((draft) => mergePayees(draft, saved.payees[0].id, savePayee(draft, "Cloud Storage")));
    expect(merged.recurringRules.find((rule) => rule.id === ruleId)?.payeeId).toBe(merged.payees[0].id);
    expect(merged.transactions).toEqual(before.transactions);
    const backup = new LocalStore().get({ includeDeleted: true });
    expect(migrated.clear().subscriptionDismissals).toEqual([]);
    const restored = migrated.replace(backup);
    expect(restored.subscriptionDismissals).toEqual(saved.subscriptionDismissals);
    expect(restored.recurringRules).toEqual(merged.recurringRules);
    expect(() => migrated.replace({ ...backup, subscriptionDismissals: ["invalid"] })).toThrow(/dismissal/);
    expect(() => migrated.replace({ ...backup, payees: [] })).toThrow(/invalid payee/);
    expect(migrated.replace({ ...before, subscriptionDismissals: undefined }).subscriptionDismissals).toEqual([]);
  });

  it("upgrades an existing version 5 ledger without reclassifying entries", async () => {
    const { store, LocalStore } = await import("../server/store");
    const before = store.get({ includeDeleted: true });
    const db = new Database(dbPath);
    db.exec(`
      DROP INDEX idx_transaction_payee;
      ALTER TABLE transactions DROP COLUMN payee_id;
      DROP TABLE payees;
      UPDATE schema_migrations SET version=5 WHERE version=8;
      UPDATE app_metadata SET value='5' WHERE key='schema_version';
    `);
    db.close();
    const migrated = new LocalStore().get({ includeDeleted: true });
    expect(migrated.version).toBe(8);
    expect(migrated).toEqual(before);
    expect(migrated.payees).toEqual([]);
    expect(new LocalStore().get({ includeDeleted: true })).toEqual(migrated);
  });

  it("saves, reuses, renames and merges linked payees and restores backups", async () => {
    const { store } = await import("../server/store");
    const original = store.get();
    const ids = original.transactions
      .filter((t) => t.type === "expense")
      .slice(0, 2)
      .map((t) => t.id);
    const saved = store.update((draft) => {
      assignPayee(draft, { transactionIds: ids, payeeName: "Quick Trip" });
      resolvePayee(draft, { payeeName: "quick  TRIP" });
    });
    expect(saved.payees).toHaveLength(1);
    expect(saved.transactions.map((t) => t.notes)).toEqual(original.transactions.map((t) => t.notes));
    const id = saved.payees[0].id;
    store.update((draft) => savePayee(draft, "QT", id));
    expect(store.get().payees[0].name).toBe("QT");
    const merged = store.update((draft) => mergePayees(draft, id, savePayee(draft, "QuikTrip")));
    expect(merged.payees).toHaveLength(1);
    expect(merged.transactions.filter((t) => t.payeeId === merged.payees[0].id)).toHaveLength(2);
    const backup = store.get({ includeDeleted: true });
    expect(store.clear().payees).toEqual([]);
    expect(store.replace(backup).payees).toEqual(merged.payees);
    const legacy = { ...original } as Partial<AppData>;
    delete legacy.payees;
    expect(store.replace(legacy as AppData).payees).toEqual([]);
  });

  it("validates a bulk operation atomically and only strips prefixes on request", async () => {
    const { store } = await import("../server/store");
    const before = store.get();
    const id = before.transactions.find((t) => t.type === "expense")!.id;
    const incomeId = before.transactions.find((t) => t.type === "income")!.id;
    expect(() => store.update((draft) => assignPayee(draft, { transactionIds: [id, incomeId], payeeName: "Walmart" }))).toThrow();
    expect(() =>
      store.update((draft) => assignPayee(draft, { transactionIds: [id], payeeName: "Walmart", expectedRevision: "old" }))
    ).toThrow();
    expect(store.get()).toEqual(before);
    const result = store.update((draft) => {
      draft.transactions.find((t) => t.id === id)!.notes = "Walmart Food";
      assignPayee(draft, { transactionIds: [id], payeeName: "Walmart", removePrefix: true });
    });
    expect(result.transactions.find((t) => t.id === id)?.notes).toBe("Food");
    expect(() =>
      store.update((draft) => {
        draft.transactions.find((t) => t.id === id)!.payeeId = "missing";
      })
    ).toThrow();
    expect(store.get()).toEqual(result);
  });

  it("can clear the sample data to an empty app state", async () => {
    const { store } = await import("../server/store");

    const data = store.clear();

    expect(data.accounts).toHaveLength(0);
    expect(data.categories).toHaveLength(0);
    expect(data.tags).toHaveLength(0);
    expect(data.transactions).toHaveLength(0);
    expect(data.monthlyReviews).toHaveLength(0);
    expect(data.settings.accent).toBe("teal");
  });
});
