import { useMemo, useState } from "react";
import { Download, UploadCloud } from "lucide-react";
import type { MutateFinanceData } from "../api";
import type { AppData, TransactionSource, TransactionType } from "../shared/types";
import { findDuplicateTransactions, parseCsv } from "../shared/csv";
import { supportsPayee } from "../shared/payees";
import { currency, todayIso } from "../shared/finance";
import { AsyncButton, Field, Panel, StatusPill } from "./Common";

type Mapping = {
  date: string;
  amount: string;
  notes: string;
  payee: string;
  type: string;
  category: string;
  incomeSource: string;
  importSource: string;
  externalId: string;
};

const transactionTypes: TransactionType[] = ["income", "expense", "refund", "adjustment", "investment_contribution"];
const emptyMapping: Mapping = {
  date: "",
  amount: "",
  notes: "",
  payee: "",
  type: "",
  category: "",
  incomeSource: "",
  importSource: "",
  externalId: ""
};
const mappingLabels: Record<keyof Mapping, string> = {
  date: "Date",
  amount: "Amount",
  notes: "Notes",
  payee: "Payee",
  type: "Type",
  category: "Category",
  incomeSource: "Income Source",
  importSource: "Import Source",
  externalId: "External ID"
};

const importSourceFromFileName = (fileName: string) =>
  fileName
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "csv-import";

const parseAmount = (value: string) => {
  const stripped = value.trim().replace(/[$,]/g, "");
  const parenthetical = stripped.match(/^\((.+)\)$/);
  return Number(parenthetical ? `-${parenthetical[1]}` : stripped || "0");
};

export const ImportExportScreen = ({
  data,
  mutate,
  refresh
}: {
  data: AppData;
  mutate: MutateFinanceData;
  refresh: () => Promise<void>;
}) => {
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Mapping>(emptyMapping);
  const [accountId, setAccountId] = useState(data.accounts[0]?.id ?? "");
  const [defaultType, setDefaultType] = useState<TransactionType>("expense");
  const [defaultCategoryId, setDefaultCategoryId] = useState(data.categories.find((category) => category.type === "expense")?.id ?? "");
  const [defaultIncomeSource, setDefaultIncomeSource] = useState("");
  const [defaultImportSource, setDefaultImportSource] = useState("");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [message, setMessage] = useState("");
  const [fileInputKey, setFileInputKey] = useState(0);

  const headers = rows[0] ?? [];
  const bodyRows = rows.slice(1).filter((row) => row.some((cell) => cell.trim()));

  const mappedTransactions = useMemo(() => {
    const indexFor = (column: string) => headers.findIndex((header) => header === column);
    const categoryIndex = indexFor(mapping.category);
    const typeIndex = indexFor(mapping.type);
    const amountIndex = indexFor(mapping.amount);
    const dateIndex = indexFor(mapping.date);
    const payeeIndex = indexFor(mapping.payee);
    const notesIndex = indexFor(mapping.notes);
    const incomeSourceIndex = indexFor(mapping.incomeSource);
    const importSourceIndex = indexFor(mapping.importSource);
    const externalIdIndex = indexFor(mapping.externalId);

    return bodyRows
      .map((row) => {
        const rawAmount = parseAmount(row[amountIndex] || "0");
        const typeValue = (row[typeIndex] || "").trim().toLowerCase();
        const type =
          mapping.type && transactionTypes.includes(typeValue as TransactionType)
            ? (typeValue as TransactionType)
            : defaultType === "expense" && rawAmount > 0
              ? "expense"
              : rawAmount < 0
                ? "expense"
                : defaultType;
        const categoryName = row[categoryIndex] || "";
        const categoryId =
          data.categories.find((category) => category.name.toLowerCase() === categoryName.toLowerCase())?.id ||
          defaultCategoryId ||
          undefined;
        const incomeSource = ((mapping.incomeSource ? row[incomeSourceIndex] : "") || defaultIncomeSource).trim();
        const importSource = ((mapping.importSource ? row[importSourceIndex] : "") || defaultImportSource).trim();
        const externalId = (mapping.externalId ? row[externalIdIndex] : "").trim();
        return {
          date: row[dateIndex] || todayIso(),
          type,
          accountId,
          amount: Math.abs(rawAmount),
          categoryId,
          tags: [],
          payeeName: supportsPayee(type) && mapping.payee ? row[payeeIndex]?.trim() || undefined : undefined,
          notes: mapping.notes ? (row[notesIndex] ?? "") : categoryName || "CSV import",
          taxRelevant: data.categories.find((category) => category.id === categoryId)?.type === "tax",
          reviewed: false,
          reconciled: false,
          source: "import" as TransactionSource,
          incomeSource: type === "income" ? incomeSource || undefined : undefined,
          importSource: importSource || undefined,
          externalId: externalId || undefined
        };
      })
      .filter((transaction) => transaction.accountId && transaction.amount > 0);
  }, [accountId, bodyRows, data.categories, defaultCategoryId, defaultImportSource, defaultIncomeSource, defaultType, headers, mapping]);

  const duplicates = useMemo(
    () =>
      findDuplicateTransactions(
        mappedTransactions,
        data.transactions.map((t) => ({
          ...t,
          payeeName: data.payees.find((p) => p.id === t.payeeId)?.name
        }))
      ),
    [mappedTransactions, data.transactions, data.payees]
  );
  const importableCount = mappedTransactions.filter((_, index) => !skipDuplicates || !duplicates[index]).length;
  const hasImportIds = mappedTransactions.some((transaction) => transaction.externalId || transaction.importSource);

  const resetImportFields = () => {
    setRows([]);
    setMapping(emptyMapping);
    setAccountId(data.accounts.find((account) => !account.archived)?.id ?? data.accounts[0]?.id ?? "");
    setDefaultType("expense");
    setDefaultCategoryId(data.categories.find((category) => category.type === "expense" && !category.archived)?.id ?? "");
    setDefaultIncomeSource("");
    setDefaultImportSource("");
    setSkipDuplicates(true);
    setFileInputKey((current) => current + 1);
  };

  const handleFile = async (file?: File) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseCsv(text);
    setRows(parsed);
    setDefaultImportSource(importSourceFromFileName(file.name));
    const fileHeaders = parsed[0] ?? [];
    const match = (candidates: string[]) =>
      candidates.map((candidate) => fileHeaders.find((header) => header.toLowerCase().includes(candidate))).find(Boolean) || "";
    setMapping({
      date: match(["date", "posted"]),
      amount: match(["amount", "debit", "credit"]),
      payee: match(["payee", "merchant", "vendor"]),
      notes: match(["description", "memo", "note"]) || fileHeaders.find((header) => header.toLowerCase() === "name") || "",
      type: match(["type"]),
      category: match(["category"]),
      incomeSource: match(["income source", "employer", "client", "job", "payer"]),
      importSource: match(["import source"]),
      externalId: match(["external id", "import id", "transaction id"])
    });
    setMessage(`${Math.max(parsed.length - 1, 0)} rows loaded.`);
  };

  const saveImport = async () => {
    let saved = 0;
    for (const [index, transaction] of mappedTransactions.entries()) {
      if (skipDuplicates && duplicates[index]) continue;
      await mutate("/api/transactions", { method: "POST", body: JSON.stringify(transaction) });
      saved += 1;
    }
    await refresh();
    resetImportFields();
    setMessage(`${saved} transactions imported. Select a CSV to start another import.`);
  };

  const exportUrl = `/api/export/transactions.csv`;

  return (
    <div className="screen-grid two-column">
      <Panel title="CSV Export">
        <div className="export-grid">
          <a className="button primary" href={exportUrl}>
            <Download size={16} />
            All Transactions
          </a>
          <a className="button" href={`${exportUrl}?taxOnly=true`}>
            <Download size={16} />
            Tax Entries
          </a>
          {data.accounts.map((account) => (
            <a className="button" href={`${exportUrl}?accountId=${account.id}`} key={account.id}>
              <Download size={16} />
              {account.name}
            </a>
          ))}
        </div>
      </Panel>

      <Panel title="CSV Import">
        <div className="form-grid">
          <Field label="Bank File">
            <input key={fileInputKey} type="file" accept=".csv,text/csv" onChange={(event) => handleFile(event.target.files?.[0])} />
          </Field>
          <Field label="Account">
            <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              {data.accounts.map((account) => (
                <option value={account.id} key={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Default Type">
            <select value={defaultType} onChange={(event) => setDefaultType(event.target.value as TransactionType)}>
              {transactionTypes.map((type) => (
                <option value={type} key={type}>
                  {type.replace("_", " ")}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Default Category">
            <select value={defaultCategoryId} onChange={(event) => setDefaultCategoryId(event.target.value)}>
              <option value="">Uncategorized</option>
              {data.categories.map((category) => (
                <option value={category.id} key={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Default Income Source">
            <input value={defaultIncomeSource} onChange={(event) => setDefaultIncomeSource(event.target.value)} />
          </Field>
          <Field label="Default Import Source">
            <input value={defaultImportSource} onChange={(event) => setDefaultImportSource(event.target.value)} />
          </Field>
          {headers.length > 0 && (
            <>
              {(
                ["date", "amount", "payee", "notes", "type", "category", "incomeSource", "importSource", "externalId"] as (keyof Mapping)[]
              ).map((key) => (
                <Field label={`${mappingLabels[key]} Column`} key={key}>
                  <select value={mapping[key]} onChange={(event) => setMapping({ ...mapping, [key]: event.target.value })}>
                    <option value="">None</option>
                    {headers.map((header) => (
                      <option value={header} key={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            </>
          )}
          <label className="check-row">
            <input type="checkbox" checked={skipDuplicates} onChange={(event) => setSkipDuplicates(event.target.checked)} />
            Skip duplicates
          </label>
          <AsyncButton
            className="button primary"
            onClick={saveImport}
            disabled={!mappedTransactions.length || !mapping.date || !mapping.amount}
          >
            <UploadCloud size={16} />
            Import {importableCount}
          </AsyncButton>
          {message && <StatusPill tone="info">{message}</StatusPill>}
        </div>
      </Panel>

      <Panel title="Import Preview" className="span-2">
        <div className="table-wrap">
          <table data-responsive="true">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Payee</th>
                <th>Notes</th>
                <th>Category</th>
                <th>Income Source</th>
                {hasImportIds && <th>Import ID</th>}
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {mappedTransactions.slice(0, 25).map((transaction, index) => (
                <tr key={`${transaction.date}-${transaction.notes}-${index}`}>
                  <td data-label="Date">{transaction.date}</td>
                  <td data-label="Type">{transaction.type.replace("_", " ")}</td>
                  <td data-label="Payee">{transaction.payeeName}</td>
                  <td data-label="Notes">{transaction.notes}</td>
                  <td data-label="Category">
                    {data.categories.find((category) => category.id === transaction.categoryId)?.name ?? "Uncategorized"}
                  </td>
                  <td data-label="Income source">{transaction.incomeSource || ""}</td>
                  {hasImportIds && <td data-label="Import ID">{transaction.externalId || transaction.importSource || ""}</td>}
                  <td data-label="Amount" className="numeric">
                    {currency(transaction.amount)}
                  </td>
                  <td data-label="Status">
                    {duplicates[index] ? <StatusPill tone="warn">duplicate</StatusPill> : <StatusPill tone="good">new</StatusPill>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
};
