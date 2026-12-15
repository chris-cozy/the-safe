import { assignPayee, mergePayees, resolvePayee, savePayee } from "./payees";
import { supportsPayee } from "../src/shared/payees";
import express from "express";
import path from "path";
import { randomUUID } from "crypto";
import { existsSync } from "fs";
import { store } from "./store";
import type {
  Account,
  AllocationRule,
  AllocationType,
  AppData,
  Budget,
  Category,
  MonthlyReview,
  ReconciliationRecord,
  RecurringRule,
  Tag,
  Transaction,
  Transfer
} from "../src/shared/types";
import { toCsv } from "../src/shared/csv";
import { calculateSplitAllocations } from "../src/shared/finance";

const app = express();
const now = () => new Date().toISOString();
const id = () => randomUUID();
const port = Number(process.env.PORT || (process.env.NODE_ENV === "production" ? 3000 : 3001));
const publicDir = path.resolve(process.cwd(), "dist");

app.use(express.json({ limit: "25mb" }));

const asyncRoute =
  (handler: express.RequestHandler): express.RequestHandler =>
  (req, res, next) =>
    Promise.resolve(handler(req, res, next)).catch(next);

const findIndex = <T extends { id: string }>(items: T[], itemId: string) => items.findIndex((item) => item.id === itemId);

const requireNumber = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const safeTags = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);

const budgetScopeFromBody = (body: Record<string, unknown>, fallback?: Budget) =>
  body.scope === "account" || (!body.scope && body.accountId && !body.categoryId)
    ? "account"
    : body.scope === "category"
      ? "category"
      : fallback?.scope || "category";

const scopedBudgetFieldsFromBody = (body: Record<string, unknown>, fallback?: Budget) => {
  const scope = budgetScopeFromBody(body, fallback);
  return {
    scope,
    categoryId: scope === "category" ? String(body.categoryId ?? fallback?.categoryId ?? "") : undefined,
    accountId: scope === "account" ? String(body.accountId ?? fallback?.accountId ?? "") : undefined
  };
};

const findDepositTransactions = (transactions: Transaction[], depositId: string) => {
  const group = transactions.filter((transaction) => !transaction.deletedAt && transaction.type === "income" && transaction.depositGroupId === depositId);
  if (group.length) return group;

  const single = transactions.find((transaction) => !transaction.deletedAt && transaction.type === "income" && transaction.id === depositId);
  if (single) return [single];

  throw new Error("Deposit event not found.");
};

const depositTransactionsFromBody = (body: Record<string, unknown>, timestamp: string, depositGroupId: string): Transaction[] => {
  const totalAmount = requireNumber(body.totalAmount ?? body.amount);
  const incomeSource = String(body.incomeSource || "").trim();
  const rawAllocations: Record<string, unknown>[] = Array.isArray(body.allocations) ? body.allocations : [];

  if (totalAmount <= 0) throw new Error("Deposit total must be positive.");
  if (!incomeSource) throw new Error("Income source is required.");

  const allocations = rawAllocations.map((allocation: Record<string, unknown>) => ({
    destinationAccountId: String(allocation.destinationAccountId || allocation.accountId || ""),
    allocationType: allocation.allocationType === "fixed" ? ("fixed" as AllocationType) : ("percentage" as AllocationType),
    allocationValue: requireNumber(allocation.allocationValue ?? allocation.value)
  }));
  const accountIds = allocations.map((allocation) => allocation.destinationAccountId).filter(Boolean);
  if (!accountIds.length) throw new Error("At least one deposit allocation is required.");
  if (new Set(accountIds).size !== accountIds.length) throw new Error("Split deposit allocations must use unique accounts.");

  const calculated = calculateSplitAllocations(totalAmount, allocations);
  if (!calculated.isBalanced) {
    throw new Error(`Split deposit allocations must equal the total deposit. Remaining amount: ${calculated.remainder.toFixed(2)}.`);
  }

  const baseNotes = String(body.notes || `${incomeSource} deposit`);
  const categoryId = body.categoryId ? String(body.categoryId) : undefined;
  return calculated.lines.map((line) => ({
    id: id(),
    date: String(body.date || timestamp.slice(0, 10)),
    type: "income",
    accountId: line.destinationAccountId,
    amount: line.amount,
    categoryId,
    tags: safeTags(body.tags),
    notes: baseNotes,
    taxRelevant: Boolean(body.taxRelevant),
    reviewed: Boolean(body.reviewed),
    reconciled: Boolean(body.reconciled),
    source: "manual",
    incomeSource,
    depositGroupId,
    depositGroupTotal: totalAmount,
    createdAt: timestamp,
    updatedAt: timestamp
  }));
};

app.get("/health", (_req, res) => {
  res.json({ ok: true, mode: process.env.APP_MODE || "local", dataDir: store.dataDir, dbFile: store.dbFile });
});

app.get("/api/data", (_req, res) => {
  res.json(store.get());
});

app.post("/api/accounts", (req, res) => {
  const account: Account = {
    id: id(),
    name: String(req.body.name || "New Account"),
    type: req.body.type || "Other",
    startingBalance: requireNumber(req.body.startingBalance),
    createdAt: now(),
    archived: Boolean(req.body.archived),
    notes: String(req.body.notes || "")
  };
  const data = store.update((draft) => {
    draft.accounts.push(account);
  });
  res.status(201).json(data);
});

app.put("/api/accounts/:id", (req, res) => {
  const data = store.update((draft) => {
    const index = findIndex(draft.accounts, req.params.id);
    if (index === -1) throw new Error("Account not found.");
    draft.accounts[index] = {
      ...draft.accounts[index],
      ...req.body,
      startingBalance: requireNumber(req.body.startingBalance, draft.accounts[index].startingBalance)
    };
  });
  res.json(data);
});

app.delete("/api/accounts/:id", (req, res) => {
  const data = store.update((draft) => {
    const account = draft.accounts.find((item) => item.id === req.params.id);
    if (!account) throw new Error("Account not found.");
    account.archived = true;
  });
  res.json(data);
});

app.post("/api/categories", (req, res) => {
  const category: Category = {
    id: id(),
    name: String(req.body.name || "New Category"),
    type: req.body.type || "general",
    color: String(req.body.color || "#22d3ee"),
    icon: String(req.body.icon || ""),
    archived: Boolean(req.body.archived)
  };
  const data = store.update((draft) => draft.categories.push(category));
  res.status(201).json(data);
});

app.put("/api/categories/:id", (req, res) => {
  const data = store.update((draft) => {
    const index = findIndex(draft.categories, req.params.id);
    if (index === -1) throw new Error("Category not found.");
    draft.categories[index] = { ...draft.categories[index], ...req.body };
  });
  res.json(data);
});

app.delete("/api/categories/:id", (req, res) => {
  const data = store.update((draft) => {
    const category = draft.categories.find((item) => item.id === req.params.id);
    if (!category) throw new Error("Category not found.");
    category.archived = true;
  });
  res.json(data);
});

app.post("/api/categories/:id/merge", (req, res) => {
  const sourceId = req.params.id;
  const targetId = String(req.body.targetCategoryId || "");
  if (!targetId || sourceId === targetId) throw new Error("Choose two different categories to merge.");

  const timestamp = now();
  const data = store.update((draft) => {
    const source = draft.categories.find((item) => item.id === sourceId);
    const target = draft.categories.find((item) => item.id === targetId);
    if (!source) throw new Error("Source category not found.");
    if (!target) throw new Error("Target category not found.");

    draft.transactions.forEach((transaction) => {
      if (transaction.categoryId === sourceId) {
        transaction.categoryId = targetId;
        transaction.updatedAt = timestamp;
      }
    });

    draft.recurringRules.forEach((rule) => {
      if (rule.categoryId === sourceId) {
        rule.categoryId = targetId;
        rule.updatedAt = timestamp;
      }
    });

    draft.budgets.forEach((budget) => {
      if (budget.scope !== "category" || budget.categoryId !== sourceId || budget.deletedAt) return;

      const duplicate = draft.budgets.find(
        (item) => item.id !== budget.id && !item.deletedAt && item.scope === "category" && item.categoryId === targetId && item.period === budget.period
      );
      if (duplicate) {
        duplicate.amount = Number((duplicate.amount + budget.amount).toFixed(2));
        duplicate.active = duplicate.active || budget.active;
        duplicate.notes = [duplicate.notes, budget.notes].filter((note) => note.trim()).join(" / ");
        duplicate.updatedAt = timestamp;
        budget.deletedAt = timestamp;
      } else {
        budget.categoryId = targetId;
      }
      budget.updatedAt = timestamp;
    });

    source.archived = true;
    source.updatedAt = timestamp;
  });
  res.json(data);
});

app.post("/api/tags", (req, res) => {
  const tag: Tag = { id: id(), name: String(req.body.name || "New Tag"), color: String(req.body.color || "#94a3b8") };
  const data = store.update((draft) => draft.tags.push(tag));
  res.status(201).json(data);
});

app.put("/api/tags/:id", (req, res) => {
  const data = store.update((draft) => {
    const index = findIndex(draft.tags, req.params.id);
    if (index === -1) throw new Error("Tag not found.");
    draft.tags[index] = { ...draft.tags[index], ...req.body };
  });
  res.json(data);
});

app.delete("/api/tags/:id", (req, res) => {
  const timestamp = now();
  const data = store.update((draft) => {
    const tag = draft.tags.find((item) => item.id === req.params.id);
    if (!tag) throw new Error("Tag not found.");
    tag.deletedAt = timestamp;
    tag.updatedAt = timestamp;
    draft.transactions.forEach((transaction) => {
      transaction.tags = transaction.tags.filter((tagId) => tagId !== req.params.id);
      transaction.updatedAt = timestamp;
    });
    draft.transfers.forEach((transfer) => {
      transfer.tags = transfer.tags.filter((tagId) => tagId !== req.params.id);
      transfer.updatedAt = timestamp;
    });
    draft.recurringRules.forEach((rule) => {
      rule.tags = rule.tags.filter((tagId) => tagId !== req.params.id);
      rule.updatedAt = timestamp;
    });
  });
  res.json(data);
});

app.post("/api/tags/:id/merge", (req, res) => {
  const sourceId = req.params.id;
  const targetId = String(req.body.targetTagId || "");
  if (!targetId || sourceId === targetId) throw new Error("Choose two different tags to merge.");

  const timestamp = now();
  const mergeTagIds = (tags: string[]) => {
    if (!tags.includes(sourceId)) return tags;

    const merged: string[] = [];
    tags.forEach((tagId) => {
      const nextId = tagId === sourceId ? targetId : tagId;
      if (!merged.includes(nextId)) merged.push(nextId);
    });
    return merged;
  };

  const data = store.update((draft) => {
    const source = draft.tags.find((item) => item.id === sourceId);
    const target = draft.tags.find((item) => item.id === targetId);
    if (!source) throw new Error("Source tag not found.");
    if (!target) throw new Error("Target tag not found.");

    draft.transactions.forEach((transaction) => {
      if (transaction.tags.includes(sourceId)) {
        transaction.tags = mergeTagIds(transaction.tags);
        transaction.updatedAt = timestamp;
      }
    });

    draft.transfers.forEach((transfer) => {
      if (transfer.tags.includes(sourceId)) {
        transfer.tags = mergeTagIds(transfer.tags);
        transfer.updatedAt = timestamp;
      }
    });

    draft.recurringRules.forEach((rule) => {
      if (rule.tags.includes(sourceId)) {
        rule.tags = mergeTagIds(rule.tags);
        rule.updatedAt = timestamp;
      }
    });

    source.deletedAt = timestamp;
    source.updatedAt = timestamp;
  });
  res.json(data);
});

app.post("/api/payees", (req, res) => {
  res.status(201).json(store.update(draft => savePayee(draft, req.body.name)));
});

app.put("/api/payees/:id", (req, res) => {
  res.json(store.update(draft => savePayee(draft, req.body.name, req.params.id)));
});

app.post("/api/payees/:id/merge", (req, res) => {
  res.json(store.update(draft => mergePayees(draft, req.params.id, req.body.targetPayeeId)));
});

app.post("/api/transactions/assign-payee", (req, res) => {
  res.json(store.update(draft => assignPayee(draft, req.body)));
});

app.post("/api/transactions", (req, res) => {
  const timestamp = now();
  const transaction: Transaction = {
    id: id(),
    date: String(req.body.date || timestamp.slice(0, 10)),
    type: req.body.type || "expense",
    accountId: String(req.body.accountId || ""),
    amount: requireNumber(req.body.amount),
    categoryId: req.body.categoryId || undefined,
    tags: safeTags(req.body.tags),
    notes: String(req.body.notes || ""),
    taxRelevant: Boolean(req.body.taxRelevant),
    reviewed: Boolean(req.body.reviewed),
    reconciled: Boolean(req.body.reconciled),
    recurringRuleId: req.body.recurringRuleId || undefined,
    source: req.body.source || (req.body.importSource || req.body.externalId ? "import" : "manual"),
    incomeSource: req.body.incomeSource ? String(req.body.incomeSource).trim() : undefined,
    depositGroupId: req.body.depositGroupId ? String(req.body.depositGroupId) : undefined,
    depositGroupTotal: req.body.depositGroupTotal === undefined ? undefined : requireNumber(req.body.depositGroupTotal),
    importSource: req.body.importSource ? String(req.body.importSource) : undefined,
    externalId: req.body.externalId ? String(req.body.externalId) : undefined,
    importBatchId: req.body.importBatchId ? String(req.body.importBatchId) : undefined,
    createdAt: timestamp,
    updatedAt: timestamp
  };
  const data = store.update((draft) => {
    if (supportsPayee(transaction.type)) transaction.payeeId = resolvePayee(draft, req.body);
    draft.transactions.push(transaction);
  });
  res.status(201).json(data);
});

app.put("/api/transactions/:id", (req, res) => {
  const data = store.update((draft) => {
    const index = findIndex(draft.transactions, req.params.id);
    if (index === -1) throw new Error("Transaction not found.");
    const existing = draft.transactions[index];
    const { payeeName, ...fields } = req.body;
    draft.transactions[index] = {
      ...existing,
      ...fields,
      payeeId: supportsPayee(fields.type ?? existing.type) ? resolvePayee(draft, req.body, existing.payeeId) : undefined,
      amount: requireNumber(req.body.amount, existing.amount),
      tags: req.body.tags === undefined ? existing.tags : safeTags(req.body.tags),
      incomeSource: req.body.incomeSource === undefined ? existing.incomeSource : String(req.body.incomeSource || "").trim() || undefined,
      depositGroupId: req.body.depositGroupId === undefined ? existing.depositGroupId : String(req.body.depositGroupId || "") || undefined,
      depositGroupTotal: req.body.depositGroupTotal === undefined ? existing.depositGroupTotal : requireNumber(req.body.depositGroupTotal),
      updatedAt: now()
    };
  });
  res.json(data);
});

app.delete("/api/transactions/:id", (req, res) => {
  const timestamp = now();
  const data = store.update((draft) => {
    const transaction = draft.transactions.find((item) => item.id === req.params.id);
    if (!transaction) throw new Error("Transaction not found.");
    transaction.deletedAt = timestamp;
    transaction.updatedAt = timestamp;
  });
  res.json(data);
});

app.post("/api/transactions/:id/duplicate", (req, res) => {
  const timestamp = now();
  const data = store.update((draft) => {
    const transaction = draft.transactions.find((item) => item.id === req.params.id);
    if (!transaction) throw new Error("Transaction not found.");
    draft.transactions.unshift({
      ...transaction,
      id: id(),
      reviewed: false,
      reconciled: false,
      recurringRuleId: undefined,
      recurringRuleVersionId: undefined,
      recurringGeneratedAt: undefined,
      depositGroupId: undefined,
      depositGroupTotal: undefined,
      source: "manual",
      importSource: undefined,
      externalId: undefined,
      importBatchId: undefined,
      deletedAt: undefined,
      notes: req.body.notes ?? `${transaction.notes} (copy)`,
      createdAt: timestamp,
      updatedAt: timestamp
    });
  });
  res.status(201).json(data);
});

app.post("/api/deposits/split", (req, res) => {
  const timestamp = now();
  const depositGroupId = id();
  const transactions = depositTransactionsFromBody(req.body, timestamp, depositGroupId);

  const data = store.update((draft) => {
    draft.transactions.unshift(...transactions);
  });
  res.status(201).json(data);
});

app.put("/api/deposits/:id", (req, res) => {
  const timestamp = now();
  const depositGroupId = req.params.id;
  const replacementTransactions = depositTransactionsFromBody(req.body, timestamp, depositGroupId);
  const data = store.update((draft) => {
    const existing = findDepositTransactions(draft.transactions, depositGroupId);
    existing.forEach((transaction) => {
      transaction.deletedAt = timestamp;
      transaction.updatedAt = timestamp;
    });
    draft.transactions.unshift(...replacementTransactions);
  });
  res.json(data);
});

app.post("/api/deposits/:id/duplicate", (req, res) => {
  const timestamp = now();
  const data = store.update((draft) => {
    const existing = findDepositTransactions(draft.transactions, req.params.id);
    const depositGroupId = id();
    const totalAmount = Number(existing.reduce((sum, transaction) => sum + transaction.amount, 0).toFixed(2));
    const notes = req.body.notes === undefined ? `${existing[0].notes} (copy)` : String(req.body.notes || existing[0].notes);
    const copies: Transaction[] = existing.map((transaction) => ({
      ...transaction,
      id: id(),
      reviewed: false,
      reconciled: false,
      recurringRuleId: undefined,
      recurringRuleVersionId: undefined,
      recurringGeneratedAt: undefined,
      source: "manual",
      depositGroupId,
      depositGroupTotal: totalAmount,
      importSource: undefined,
      externalId: undefined,
      importBatchId: undefined,
      deletedAt: undefined,
      notes,
      createdAt: timestamp,
      updatedAt: timestamp
    }));
    draft.transactions.unshift(...copies);
  });
  res.status(201).json(data);
});

app.post("/api/transfers", (req, res) => {
  const timestamp = now();
  const transfer: Transfer = {
    id: id(),
    date: String(req.body.date || timestamp.slice(0, 10)),
    sourceAccountId: String(req.body.sourceAccountId || ""),
    destinationAccountId: String(req.body.destinationAccountId || ""),
    amount: requireNumber(req.body.amount),
    notes: String(req.body.notes || ""),
    tags: safeTags(req.body.tags),
    status: req.body.status || "posted",
    createdAt: timestamp,
    updatedAt: timestamp
  };
  const data = store.update((draft) => draft.transfers.push(transfer));
  res.status(201).json(data);
});

app.put("/api/transfers/:id", (req, res) => {
  const data = store.update((draft) => {
    const index = findIndex(draft.transfers, req.params.id);
    if (index === -1) throw new Error("Transfer not found.");
    draft.transfers[index] = {
      ...draft.transfers[index],
      ...req.body,
      amount: requireNumber(req.body.amount, draft.transfers[index].amount),
      tags: req.body.tags === undefined ? draft.transfers[index].tags : safeTags(req.body.tags),
      updatedAt: now()
    };
  });
  res.json(data);
});

app.delete("/api/transfers/:id", (req, res) => {
  const timestamp = now();
  const data = store.update((draft) => {
    const transfer = draft.transfers.find((item) => item.id === req.params.id);
    if (!transfer) throw new Error("Transfer not found.");
    transfer.deletedAt = timestamp;
    transfer.updatedAt = timestamp;
  });
  res.json(data);
});

app.post("/api/budgets", (req, res) => {
  const timestamp = now();
  const scopedFields = scopedBudgetFieldsFromBody(req.body);
  const budget: Budget = {
    id: id(),
    ...scopedFields,
    period: String(req.body.period || new Date().toISOString().slice(0, 7)),
    amount: requireNumber(req.body.amount),
    notes: String(req.body.notes || ""),
    active: req.body.active !== false,
    createdAt: timestamp,
    updatedAt: timestamp
  };
  const data = store.update((draft) => {
    const existing = draft.budgets.find(
      (item) =>
        item.scope === budget.scope &&
        item.period === budget.period &&
        !item.deletedAt &&
        (budget.scope === "account" ? item.accountId === budget.accountId : item.categoryId === budget.categoryId)
    );
    if (existing) {
      Object.assign(existing, { ...budget, id: existing.id, createdAt: existing.createdAt, updatedAt: timestamp });
    } else {
      draft.budgets.push(budget);
    }
  });
  res.status(201).json(data);
});

app.put("/api/budgets/:id", (req, res) => {
  const data = store.update((draft) => {
    const index = findIndex(draft.budgets, req.params.id);
    if (index === -1) throw new Error("Budget not found.");
    const existing = draft.budgets[index];
    const scopedFields = scopedBudgetFieldsFromBody(req.body, existing);
    draft.budgets[index] = {
      ...existing,
      ...req.body,
      ...scopedFields,
      amount: requireNumber(req.body.amount, existing.amount),
      updatedAt: now()
    };
  });
  res.json(data);
});

app.delete("/api/budgets/:id", (req, res) => {
  const timestamp = now();
  const data = store.update((draft) => {
    const budget = draft.budgets.find((item) => item.id === req.params.id);
    if (!budget) throw new Error("Budget not found.");
    budget.deletedAt = timestamp;
    budget.updatedAt = timestamp;
  });
  res.json(data);
});

app.post("/api/recurring-rules", (req, res) => {
  const timestamp = now();
  const ruleId = id();
  const allocations: AllocationRule[] = (Array.isArray(req.body.allocationRules) ? req.body.allocationRules : []).map(
    (allocation: Partial<AllocationRule>) => ({
      id: allocation.id || id(),
      recurringRuleId: ruleId,
      destinationAccountId: String(allocation.destinationAccountId || ""),
      allocationType: allocation.allocationType || "percentage",
      allocationValue: requireNumber(allocation.allocationValue)
    })
  );
  const rule: RecurringRule = {
    id: ruleId,
    name: String(req.body.name || "New recurring rule"),
    transactionType: req.body.transactionType || "expense",
    amount: requireNumber(req.body.amount),
    frequency: req.body.frequency || "monthly",
    customIntervalDays: req.body.customIntervalDays ? requireNumber(req.body.customIntervalDays) : undefined,
    startDate: String(req.body.startDate || timestamp.slice(0, 10)),
    endDate: req.body.endDate || undefined,
    accountId: req.body.accountId || undefined,
    allocationRules: allocations,
    categoryId: req.body.categoryId || undefined,
    tags: safeTags(req.body.tags),
    notes: String(req.body.notes || ""),
    active: req.body.active !== false,
    createdAt: timestamp,
    updatedAt: timestamp
  };
  const data = store.update((draft) => draft.recurringRules.push(rule));
  res.status(201).json(data);
});

app.put("/api/recurring-rules/:id", (req, res) => {
  const data = store.update((draft) => {
    const index = findIndex(draft.recurringRules, req.params.id);
    if (index === -1) throw new Error("Recurring rule not found.");
    const existing = draft.recurringRules[index];
    draft.recurringRules[index] = {
      ...existing,
      ...req.body,
      amount: requireNumber(req.body.amount, existing.amount),
      customIntervalDays: req.body.customIntervalDays ? requireNumber(req.body.customIntervalDays) : existing.customIntervalDays,
      tags: req.body.tags === undefined ? existing.tags : safeTags(req.body.tags),
      allocationRules: Array.isArray(req.body.allocationRules)
        ? req.body.allocationRules.map((allocation: Partial<AllocationRule>) => ({
            id: allocation.id || id(),
            recurringRuleId: existing.id,
            destinationAccountId: String(allocation.destinationAccountId || ""),
            allocationType: allocation.allocationType || "percentage",
            allocationValue: requireNumber(allocation.allocationValue)
          }))
        : existing.allocationRules,
      updatedAt: now()
    };
  });
  res.json(data);
});

app.delete("/api/recurring-rules/:id", (req, res) => {
  const data = store.update((draft) => {
    const rule = draft.recurringRules.find((item) => item.id === req.params.id);
    if (!rule) throw new Error("Recurring rule not found.");
    rule.active = false;
    rule.updatedAt = now();
  });
  res.json(data);
});

app.post("/api/reconciliations", (req, res) => {
  const timestamp = now();
  const calculatedEndingBalance = requireNumber(req.body.calculatedEndingBalance);
  const actualEndingBalance = requireNumber(req.body.actualEndingBalance);
  const record: ReconciliationRecord = {
    id: id(),
    accountId: String(req.body.accountId || ""),
    month: String(req.body.month || timestamp.slice(0, 7)),
    startingBalance: requireNumber(req.body.startingBalance),
    calculatedEndingBalance,
    actualEndingBalance,
    difference: Number((actualEndingBalance - calculatedEndingBalance).toFixed(2)),
    status: req.body.status || (Math.abs(actualEndingBalance - calculatedEndingBalance) < 0.01 ? "balanced" : "needs_review"),
    notes: String(req.body.notes || ""),
    createdAt: timestamp,
    updatedAt: timestamp
  };
  const data = store.update((draft) => {
    const existing = draft.reconciliationRecords.find((item) => item.accountId === record.accountId && item.month === record.month && !item.deletedAt);
    if (existing) {
      Object.assign(existing, { ...record, id: existing.id, createdAt: existing.createdAt, updatedAt: timestamp });
    } else {
      draft.reconciliationRecords.push(record);
    }
  });
  res.status(201).json(data);
});

app.put("/api/reconciliations/:id", (req, res) => {
  const data = store.update((draft) => {
    const index = findIndex(draft.reconciliationRecords, req.params.id);
    if (index === -1) throw new Error("Reconciliation not found.");
    const calculatedEndingBalance = requireNumber(req.body.calculatedEndingBalance, draft.reconciliationRecords[index].calculatedEndingBalance);
    const actualEndingBalance = requireNumber(req.body.actualEndingBalance, draft.reconciliationRecords[index].actualEndingBalance);
    draft.reconciliationRecords[index] = {
      ...draft.reconciliationRecords[index],
      ...req.body,
      calculatedEndingBalance,
      actualEndingBalance,
      difference: Number((actualEndingBalance - calculatedEndingBalance).toFixed(2)),
      updatedAt: now()
    };
  });
  res.json(data);
});

app.delete("/api/reconciliations/:id", (req, res) => {
  const timestamp = now();
  const data = store.update((draft) => {
    const record = draft.reconciliationRecords.find((item) => item.id === req.params.id);
    if (!record) throw new Error("Reconciliation not found.");
    record.deletedAt = timestamp;
    record.updatedAt = timestamp;
  });
  res.json(data);
});

app.post("/api/monthly-reviews", (req, res) => {
  const timestamp = now();
  const month = String(req.body.month || timestamp.slice(0, 7));
  const notes = String(req.body.notes ?? "");
  const data = store.update((draft) => {
    const reviews = draft.monthlyReviews ?? (draft.monthlyReviews = []);
    const existing = reviews.find((item) => item.month === month && !item.deletedAt);
    if (!notes.trim()) {
      if (existing) {
        existing.notes = "";
        existing.deletedAt = timestamp;
        existing.updatedAt = timestamp;
      }
      return;
    }

    if (existing) {
      existing.notes = notes;
      existing.updatedAt = timestamp;
      return;
    }

    const review: MonthlyReview = {
      id: id(),
      month,
      notes,
      createdAt: timestamp,
      updatedAt: timestamp
    };
    reviews.push(review);
  });
  res.status(201).json(data);
});

app.put("/api/settings", (req, res) => {
  const data = store.update((draft) => {
    draft.settings = { ...draft.settings, ...req.body };
  });
  res.json(data);
});

app.get("/api/export/transactions.csv", (req, res) => {
  const data = store.get();
  const start = String(req.query.start || "");
  const end = String(req.query.end || "");
  const accountId = String(req.query.accountId || "");
  const categoryId = String(req.query.categoryId || "");
  const type = String(req.query.type || "");
  const taxOnly = req.query.taxOnly === "true";

  const rows = data.transactions
    .filter((transaction) => !start || transaction.date >= start)
    .filter((transaction) => !end || transaction.date <= end)
    .filter((transaction) => !accountId || transaction.accountId === accountId)
    .filter((transaction) => !categoryId || transaction.categoryId === categoryId)
    .filter((transaction) => !type || transaction.type === type)
    .filter((transaction) => !taxOnly || transaction.taxRelevant || data.categories.find((category) => category.id === transaction.categoryId)?.type === "tax")
    .map((transaction) => ({
      id: transaction.id,
      date: transaction.date,
      type: transaction.type,
      account: data.accounts.find((account) => account.id === transaction.accountId)?.name || "",
      amount: transaction.amount,
      category: data.categories.find((category) => category.id === transaction.categoryId)?.name || "",
      tags: transaction.tags.map((tagId) => data.tags.find((tag) => tag.id === tagId)?.name || tagId).join("; "),
      notes: transaction.notes,
      payee: data.payees.find(p => p.id === transaction.payeeId)?.name ?? "",
      incomeSource: transaction.incomeSource || "",
      depositGroupId: transaction.depositGroupId || "",
      depositGroupTotal: transaction.depositGroupTotal || "",
      source: transaction.source || "",
      importSource: transaction.importSource || "",
      externalId: transaction.externalId || "",
      taxRelevant: transaction.taxRelevant ? "yes" : "no",
      reviewed: transaction.reviewed ? "yes" : "no",
      reconciled: transaction.reconciled ? "yes" : "no"
    }));

  const csv = toCsv(rows, [
    { key: "id", label: "ID" },
    { key: "date", label: "Date" },
    { key: "type", label: "Type" },
    { key: "account", label: "Account" },
    { key: "amount", label: "Amount" },
    { key: "category", label: "Category" },
    { key: "tags", label: "Tags" },
    { key: "notes", label: "Notes" },
    { key: "payee", label: "Payee" },
    { key: "incomeSource", label: "Income Source" },
    { key: "depositGroupId", label: "Deposit Group ID" },
    { key: "depositGroupTotal", label: "Deposit Group Total" },
    { key: "source", label: "Source" },
    { key: "importSource", label: "Import Source" },
    { key: "externalId", label: "External ID" },
    { key: "taxRelevant", label: "Tax Relevant" },
    { key: "reviewed", label: "Reviewed" },
    { key: "reconciled", label: "Reconciled" }
  ]);

  res.header("Content-Type", "text/csv");
  res.attachment("the-safe-transactions.csv");
  res.send(csv);
});

app.get("/api/backup", (_req, res) => {
  res.header("Content-Type", "application/json");
  res.attachment(`the-safe-backup-${new Date().toISOString().slice(0, 10)}.json`);
  res.send(JSON.stringify(store.get({ includeDeleted: true }), null, 2));
});

app.post("/api/restore", (req, res) => {
  res.json(store.replace(req.body as AppData));
});

app.post("/api/reset", (_req, res) => {
  res.json(store.reset());
});

app.post("/api/clear", (_req, res) => {
  res.json(store.clear());
});

if (existsSync(publicDir)) {
  app.use(express.static(publicDir));
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api") && req.path !== "/health") {
      res.sendFile(path.join(publicDir, "index.html"));
      return;
    }
    next();
  });
}

app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(error);
  res.status(400).json({ error: error.message || "Request failed." });
});

app.listen(port, process.env.HOST || "0.0.0.0", () => {
  console.log(`The Safe listening on http://localhost:${port}`);
  console.log(`Local SQLite database: ${store.dbFile}`);
});
