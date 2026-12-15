import { nameKey } from "./payees";
import type { Transaction } from "./types";

export const escapeCsv = (value: unknown) => {
  const text = String(value ?? "");
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
};

export const toCsv = <T extends Record<string, unknown>>(rows: T[], columns: { key: keyof T; label: string }[]) => {
  const header = columns.map((column) => escapeCsv(column.label)).join(",");
  const body = rows.map((row) => columns.map((column) => escapeCsv(row[column.key])).join(",")).join("\n");
  return [header, body].filter(Boolean).join("\n");
};

export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (quoted) {
      if (char === '"' && next === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") {
      cell += char;
    }
  }

  row.push(cell);
  if (row.some((value) => value.trim().length > 0)) rows.push(row);
  return rows;
};

type DuplicateComparable = Pick<Transaction, "date" | "accountId" | "amount" | "type" | "notes"> &
  Partial<Pick<Transaction, "importSource" | "externalId">> & { payeeName?: string };

const transactionImportIdentity = (transaction: DuplicateComparable) => {
  const importSource = transaction.importSource?.trim().toLowerCase();
  const externalId = transaction.externalId?.trim();
  if (!importSource || !externalId) return "";
  return [transaction.accountId, importSource, externalId].join("|");
};

export const transactionSignature = (transaction: Pick<Transaction, "date" | "accountId" | "amount" | "type" | "notes">) =>
  [
    transaction.date,
    transaction.accountId,
    transaction.type,
    Number(transaction.amount).toFixed(2),
    transaction.notes.trim().toLowerCase()
  ].join("|");

export const findDuplicateTransactions = (incoming: DuplicateComparable[], existing: DuplicateComparable[]) => {
  const importIdentities = new Set(existing.map(transactionImportIdentity).filter(Boolean));
  const signatures = new Map<string, Set<string>>();
  for (const row of existing) {
    const signature = transactionSignature(row);
    const names = signatures.get(signature) ?? new Set<string>();
    names.add(nameKey(row.payeeName ?? ""));
    signatures.set(signature, names);
    // A legacy CSV may still contain the original combined description.
    if (row.payeeName) {
      const combined = transactionSignature({ ...row, notes: row.payeeName + " " + row.notes });
      const aliases = signatures.get(combined) ?? new Set<string>();
      aliases.add(nameKey(row.payeeName));
      signatures.set(combined, aliases);
    }
  }
  return incoming.map((transaction) => {
    const importIdentity = transactionImportIdentity(transaction);
    if (importIdentity) return importIdentities.has(importIdentity);
    const known = signatures.get(transactionSignature(transaction));
    const payee = nameKey(transaction.payeeName ?? "");
    if (known && (!payee || known.has("") || known.has(payee))) return true;
    if (!payee) return false;
    const legacy = transactionSignature({ ...transaction, notes: payee + " " + transaction.notes });
    return signatures.get(legacy)?.has("") ?? false;
  });
};
