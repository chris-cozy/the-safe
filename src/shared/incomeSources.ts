import { cleanName, nameKey } from "./payees";
import type { Transaction } from "./types";

export function incomeSourceOptions(transactions: Transaction[]) {
  const sources = new Map<string, string>();
  for (const transaction of transactions) {
    if (transaction.type !== "income" || transaction.deletedAt) continue;
    const name = transaction.incomeSource?.trim();
    if (!name) continue;
    const id = nameKey(name);
    if (!sources.has(id)) sources.set(id, name);
  }
  return Array.from(sources, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export function incomeSourceInput(options: ReturnType<typeof incomeSourceOptions>, value: string, original?: string) {
  if (value === original) return original;
  const key = nameKey(value);
  return options.find((option) => option.id === key)?.name ?? cleanName(value);
}
