import { useMemo, useState } from "react";
import { Download, Save } from "lucide-react";
import type { MutateFinanceData } from "../api";
import type { AppData, Transaction } from "../shared/types";
import { currency, taxRelevantTransactions } from "../shared/finance";
import { Field, MetricCard, Panel, StatusPill } from "./Common";

export const TaxScreen = ({ data, mutate }: { data: AppData; mutate: MutateFinanceData }) => {
  const [year, setYear] = useState(new Date().getFullYear());
  const taxRows = useMemo(() => taxRelevantTransactions(data, year), [data, year]);
  const income = taxRows.filter((row) => row.type === "income").reduce((sum, row) => sum + row.amount, 0);
  const expenses = taxRows.filter((row) => row.type === "expense").reduce((sum, row) => sum + row.amount, 0);
  const deductible = taxRows
    .filter((row) => row.type === "expense" || row.type === "investment_contribution")
    .reduce((sum, row) => sum + row.amount, 0);

  const updateTransaction = async (transaction: Transaction, patch: Partial<Transaction>) => {
    await mutate(`/api/transactions/${transaction.id}`, { method: "PUT", body: JSON.stringify(patch) });
  };

  return (
    <div className="screen-stack">
      <div className="toolbar-panel">
        <Field label="Tax Year">
          <input type="number" value={year} onChange={(event) => setYear(Number(event.target.value))} />
        </Field>
        <a className="button" href={`/api/export/transactions.csv?taxOnly=true&start=${year}-01-01&end=${year}-12-31`}>
          <Download size={16} />
          Export CSV
        </a>
      </div>

      <div className="metric-grid">
        <MetricCard label="Marked income" value={income} tone="green" />
        <MetricCard label="Marked expenses" value={expenses} tone="amber" />
        <MetricCard label="Deductible candidates" value={deductible} tone="magenta" />
        <MetricCard label="Entries" value={String(taxRows.length)} detail="Flagged or tax category" tone="blue" />
      </div>

      <Panel title="Tax-Relevant Transactions">
        <div className="table-wrap">
          <table data-responsive="true">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Details</th>
                <th>Category</th>
                <th>Amount</th>
                <th>Notes</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {taxRows.map((transaction) => (
                <tr key={transaction.id}>
                  <td data-label="Date">{transaction.date}</td>
                  <td data-label="Type">
                    <StatusPill tone={transaction.type === "income" ? "good" : "warn"}>{transaction.type.replace("_", " ")}</StatusPill>
                  </td>
                  <td data-label="Details">
                    {transaction.payeeId && <strong>{data.payees.find((p) => p.id === transaction.payeeId)?.name} · </strong>}
                    <strong>{data.accounts.find((account) => account.id === transaction.accountId)?.name}</strong>
                    <span className="muted">
                      {transaction.tags.map((tagId) => data.tags.find((tag) => tag.id === tagId)?.name ?? tagId).join(", ") || "No tags"}
                    </span>
                  </td>
                  <td data-label="Category">
                    {data.categories.find((category) => category.id === transaction.categoryId)?.name ?? "Uncategorized"}
                  </td>
                  <td data-label="Amount" className="numeric">
                    {currency(transaction.amount)}
                  </td>
                  <td data-label="Description">
                    <input value={transaction.notes} onChange={(event) => updateTransaction(transaction, { notes: event.target.value })} />
                  </td>
                  <td className="actions-cell">
                    <button
                      className="icon-button"
                      onClick={() => updateTransaction(transaction, { taxRelevant: !transaction.taxRelevant })}
                      title="Toggle tax flag"
                    >
                      <Save size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Tax Categories">
        <div className="chip-grid">
          {data.categories
            .filter((category) => category.type === "tax" || category.name.toLowerCase().includes("tax"))
            .map((category) => (
              <span className="tag-chip" key={category.id} style={{ borderColor: category.color }}>
                {category.name}
              </span>
            ))}
        </div>
      </Panel>
    </div>
  );
};
