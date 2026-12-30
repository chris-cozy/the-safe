import { randomUUID } from "node:crypto";
import type { AppData } from "../src/shared/types";
import { cleanName, nameKey, supportsPayee, withoutPayeePrefix, type PayeeInput } from "../src/shared/payees";

export function savePayee(data: AppData, name: string, id?: string) {
  if (typeof name !== "string" || !cleanName(name)) throw new Error("Enter a payee name.");
  const existing = data.payees.find((p) => nameKey(p.name) === nameKey(name));
  if (existing && existing.id !== id) {
    if (id) throw new Error("This payee already exists. Merge the two payees instead.");
    return existing.id;
  }
  const timestamp = new Date().toISOString();
  if (id) {
    const payee = data.payees.find((p) => p.id === id);
    if (!payee) throw new Error("Payee not found.");
    Object.assign(payee, { name: cleanName(name), updatedAt: timestamp });
    return id;
  }
  const payee = { id: randomUUID(), name: cleanName(name), createdAt: timestamp, updatedAt: timestamp };
  data.payees.push(payee);
  return payee.id;
}

export function resolvePayee(data: AppData, input: PayeeInput, fallback?: string) {
  if (input.payeeName !== undefined) return savePayee(data, input.payeeName);
  if (input.payeeId === undefined) return fallback;
  if (!input.payeeId) return undefined;
  if (!data.payees.some((p) => p.id === input.payeeId)) throw new Error("Payee not found.");
  return input.payeeId;
}

export function mergePayees(data: AppData, source: string, target: string) {
  if (source === target || ![source, target].every((id) => data.payees.some((p) => p.id === id))) {
    throw new Error("Select two different payees.");
  }
  const timestamp = new Date().toISOString();
  for (const tx of data.transactions) {
    if (tx.payeeId === source) {
      tx.payeeId = target;
      tx.updatedAt = timestamp;
    }
  }
  for (const rule of data.recurringRules) {
    if (rule.payeeId === source) {
      rule.payeeId = target;
      rule.updatedAt = timestamp;
    }
  }
  data.payees = data.payees.filter((p) => p.id !== source);
}

export function assignPayee(
  data: AppData,
  input: PayeeInput & {
    transactionIds: string[];
    removePrefix?: boolean;
    expectedRevision?: string;
  }
) {
  if (input.expectedRevision && input.expectedRevision !== data.updatedAt) {
    throw new Error("Data changed. Refresh the ledger and review your selection again.");
  }
  if (!Array.isArray(input.transactionIds) || !input.transactionIds.length) throw new Error("Select transactions.");
  const ids = new Set(input.transactionIds);
  const rows = data.transactions.filter((t) => ids.has(t.id) && !t.deletedAt && supportsPayee(t.type));
  if (rows.length !== ids.size) throw new Error("Select only existing expenses and refunds.");
  const id = resolvePayee(data, input);
  const payee = data.payees.find((p) => p.id === id);
  if (!payee) throw new Error("Select a payee.");
  const timestamp = new Date().toISOString();
  for (const tx of rows) {
    tx.payeeId = payee.id;
    if (input.removePrefix === true) tx.notes = withoutPayeePrefix(tx.notes, payee.name);
    tx.updatedAt = timestamp;
  }
}
