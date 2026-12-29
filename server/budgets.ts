import { randomUUID } from "crypto";
import type { AppData, Budget, BudgetAssignment } from "../src/shared/types";

type PlanInput = {
  name: string;
  limits: Partial<Budget>[];
  assignment?: Pick<BudgetAssignment, "kind" | "period">;
};

export function setBudgetAssignment(data: AppData, { period, kind, planId }: BudgetAssignment) {
  if (!data.budgetPlans?.some((plan) => plan.id === planId)) throw new Error("Choose an existing budget.");
  const assignments = (data.budgetAssignments ??= []);
  const existing = assignments.find((item) => item.period === period && item.kind === kind);
  if (existing) existing.planId = planId;
  else assignments.push({ period, kind, planId });
}

export function removeBudgetAssignment(data: AppData, kind: string, period: string) {
  const assignments = data.budgetAssignments ?? [];
  const index = assignments.findIndex((item) => item.period === period && item.kind === kind);
  if (index < 0) throw new Error("Budget assignment not found.");
  assignments.splice(index, 1);
}

export function saveBudgetPlan(data: AppData, input: PlanInput, id?: string) {
  const name = input.name?.trim();
  if (!name) throw new Error("Enter a budget name.");
  if (!Array.isArray(input.limits) || !input.limits.length) throw new Error("Add at least one spending limit.");
  const plans = (data.budgetPlans ??= []);
  const planId = id ?? randomUUID();
  const plan = plans.find((item) => item.id === planId);
  if (id && !plan) throw new Error("Budget not found.");
  if (plan) plan.name = name;
  else plans.push({ id: planId, name });

  const timestamp = new Date().toISOString();
  const remaining = new Map(data.budgets.filter((item) => item.planId === planId && !item.deletedAt).map((item) => [item.id, item]));
  for (const limit of input.limits) {
    const existing = limit.id ? remaining.get(limit.id) : undefined;
    if (limit.id && !existing) throw new Error("Unknown or repeated spending limit.");
    if (typeof limit.amount !== "number" || !Number.isFinite(limit.amount) || limit.amount < 0)
      throw new Error("Enter a valid spending limit.");
    if (limit.scope !== "category" && limit.scope !== "account") throw new Error("Select a category or account.");
    const fields = {
      planId,
      scope: limit.scope,
      categoryId: limit.scope === "category" ? limit.categoryId : undefined,
      accountId: limit.scope === "account" ? limit.accountId : undefined,
      amount: limit.amount,
      active: limit.active !== false,
      notes: String(limit.notes ?? "").trim(),
      updatedAt: timestamp
    };
    if (existing) {
      Object.assign(existing, fields);
      remaining.delete(existing.id);
    } else {
      data.budgets.push({ ...fields, id: randomUUID(), createdAt: timestamp });
    }
  }
  for (const removed of remaining.values()) {
    removed.deletedAt = timestamp;
    removed.updatedAt = timestamp;
  }
  if (input.assignment) setBudgetAssignment(data, { ...input.assignment, planId });
  return planId;
}

export function deleteBudgetPlan(data: AppData, id: string) {
  if (data.budgetAssignments?.some((item) => item.planId === id))
    throw new Error("This budget is still assigned. Change its assignments before deleting it.");
  if (!data.budgetPlans?.some((plan) => plan.id === id)) throw new Error("Budget not found.");
  data.budgetPlans = data.budgetPlans.filter((plan) => plan.id !== id);
  data.budgets = data.budgets.filter((item) => item.planId !== id);
}
