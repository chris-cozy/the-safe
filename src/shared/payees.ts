import type { AppData, Transaction, TransactionType } from "./types";

export const supportsPayee = (type: TransactionType) => type === "expense" || type === "refund";
export const cleanName = (name: string) => name.trim().replace(/\s+/g, " ");
export const nameKey = (name: string) => cleanName(name).toLowerCase();

export const withoutPayeePrefix = (notes: string, name: string) => {
  const cleaned = cleanName(name);
  if (!cleaned) return notes;
  const prefix = cleaned
    .split(" ")
    .map((part) => part.replace(/[.*+?^$()|[\]\\]/g, "\\$&"))
    .join("\\s+");
  const rest = notes.replace(new RegExp("^\\s*" + prefix + "(?=\\s|[,:–—-]|$)[\\s,:–—-]*", "iu"), "");
  return rest.trim() ? rest : notes;
};

export function describeEntry(data: AppData, entry: Transaction) {
  const payee = data.payees.find((item) => item.id === entry.payeeId)?.name;
  return payee || entry.notes || entry.incomeSource || entry.type.replace("_", " ");
}

export type PayeeInput = { payeeId?: string | null; payeeName?: string };
export function payeeInput(data: AppData, name: string): PayeeInput {
  const known = data.payees.find((item) => nameKey(item.name) === nameKey(name));
  if (known) return { payeeId: known.id };
  return cleanName(name) ? { payeeName: cleanName(name) } : { payeeId: null };
}
