import type { AppData } from "../src/shared/types";

export function removeRecurringRule(data: AppData, id: string, action: "disable" | "delete") {
  const rule = data.recurringRules.find((item) => item.id === id && !item.deletedAt);
  if (!rule) throw new Error("Recurring rule not found.");

  rule.active = false;
  rule.updatedAt = new Date().toISOString();
  // Keep historical transactions and version snapshots linked to the original rule.
  if (action === "delete") rule.deletedAt = rule.updatedAt;
}
