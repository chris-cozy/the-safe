import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ViewId } from "../App";
import type { AppData } from "../shared/types";
import {
  budgetPerformance,
  currency,
  dashboardSummary,
  monthKey,
  monthlySpending,
  netWorthTimeline,
  nextTaxFilingDeadline,
  recurringPreview
} from "../shared/finance";
import { Panel, MetricCard, StatusPill } from "./Common";

const displayDate = (isoDate: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(`${isoDate}T00:00:00`));

const isoDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const monthLabel = (date: Date) => new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" }).format(date);

const nextCalendarMonthWindow = () => {
  const today = new Date();
  const localToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const start = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const end = new Date(today.getFullYear(), today.getMonth() + 2, 0);
  const horizonDays = Math.max(1, Math.ceil((end.getTime() - localToday.getTime()) / 86_400_000));

  return {
    start: isoDate(start),
    end: isoDate(end),
    label: monthLabel(start),
    horizonDays
  };
};

const recurringIsDeposit = (transactionType: string) => transactionType === "income" || transactionType === "refund";
const signedRecurringAmount = (amount: number, isDeposit: boolean) => `${isDeposit ? "+" : "-"}${currency(Math.abs(amount))}`;

const spendingMonthOverMonth = (data: AppData, currentPeriod: string) => {
  const now = new Date();
  const previousMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const previousPeriod = monthKey(previousMonth);
  const currentSpend = monthlySpending(data.transactions, currentPeriod);
  const previousSpend = monthlySpending(data.transactions, previousPeriod);

  if (previousSpend <= 0) {
    return {
      value: "No prior data",
      detail: `Add ${monthLabel(previousMonth)} spending`,
      tone: "blue" as const
    };
  }

  const percentChange = ((currentSpend - previousSpend) / previousSpend) * 100;
  const trendDirection = percentChange === 0 ? "Flat" : percentChange < 0 ? "Down" : "Up";

  return {
    value: `${percentChange > 0 ? "+" : ""}${percentChange.toFixed(1)}%`,
    detail: `${trendDirection} vs ${monthLabel(previousMonth)}`,
    tone: percentChange === 0 ? ("blue" as const) : percentChange < 0 ? ("green" as const) : ("red" as const)
  };
};

export const Dashboard = ({ data, setView }: { data: AppData; setView: (view: ViewId) => void }) => {
  const period = monthKey(new Date());
  const summary = dashboardSummary(data, period);
  const netWorth = netWorthTimeline(data, 8);
  const spendingTrend = spendingMonthOverMonth(data, period);
  const budgets = budgetPerformance(data, period);
  const budgetChartData = budgets.map((item) => ({
    name: item.budget.scope === "account" ? `Account: ${item.account?.name ?? "Unknown"}` : item.category?.name ?? "Budget",
    budget: item.budget.amount,
    actual: item.actual
  }));
  const budgetChartHeight = Math.max(360, budgetChartData.length * 64 + 100);
  const nextMonth = nextCalendarMonthWindow();
  const upcoming = recurringPreview(data.recurringRules, nextMonth.horizonDays).filter((item) => item.date >= nextMonth.start && item.date <= nextMonth.end);
  const recentTransactions = [...data.transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7);
  const filingReminder = nextTaxFilingDeadline();
  const reminderTiming = filingReminder.daysUntil === 0 ? "Due today" : `${filingReminder.daysUntil} days away`;

  return (
    <div className="screen-stack">
      <div className="metric-grid">
        <MetricCard label="Total net worth" value={summary.netWorth} detail={`${summary.balances.filter((item) => !item.archived).length} active accounts`} tone="teal" />
        <MetricCard label="Recurring Monthly Income" value={summary.monthlyIncome} detail="Transfers excluded" tone="green" />
        <MetricCard label="This Month's Spending" value={summary.monthlySpending} detail={`${summary.monthlyRefunds ? currency(summary.monthlyRefunds) : "$0.00"} refunds`} tone="amber" />
        <MetricCard label="Spending MoM" value={spendingTrend.value} detail={spendingTrend.detail} tone={spendingTrend.tone} />
        <MetricCard label="Savings rate" value={`${summary.savingsRate.toFixed(1)}%`} detail={`${summary.unreconciledAccounts} accounts need review`} tone="magenta" />
        <MetricCard label="Tax filing deadline" value={displayDate(filingReminder.date)} detail={`${filingReminder.label} - ${reminderTiming}`} tone="blue" />
      </div>

      <div className="dashboard-grid">
        <Panel title="Net Worth Over Time" className="span-2 dashboard-net-worth-panel">
          <div className="chart-box dashboard-net-worth-chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={netWorth}>
                <CartesianGrid stroke="#24303d" />
                <XAxis dataKey="month" stroke="#8ea3b8" />
                <YAxis stroke="#8ea3b8" tickFormatter={(value) => `$${Math.round(Number(value) / 1000)}k`} />
                <Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ background: "#0c1118", border: "1px solid #263447" }} />
                <Line type="monotone" dataKey="netWorth" stroke="#22d3ee" strokeWidth={3} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel
          title="Account Balances"
          className="account-balances-panel dashboard-top-panel"
          action={
            <button className="button small" onClick={() => setView("accounts")}>
              Manage
            </button>
          }
        >
          <div className="table-wrap dashboard-table-wrap">
            <table className="dashboard-table account-balances-table">
              <colgroup>
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Balance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {summary.balances.map((balance) => (
                  <tr key={balance.accountId}>
                    <td>
                      <strong>{balance.accountName}</strong>
                      <span className="muted">{balance.type}</span>
                    </td>
                    <td className="numeric">{currency(balance.balance)}</td>
                    <td>{balance.archived ? <StatusPill>Archived</StatusPill> : <StatusPill tone="good">Active</StatusPill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Budget vs. Actual" className="span-2 dashboard-budget-panel" action={<StatusPill tone="info">{period}</StatusPill>}>
          <div className="chart-box budget-chart-box" style={{ minHeight: budgetChartHeight }}>
            {budgetChartData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={budgetChartData} layout="vertical" margin={{ top: 8, right: 24, bottom: 8, left: 12 }}>
                  <CartesianGrid stroke="#24303d" />
                  <XAxis type="number" stroke="#8ea3b8" tickFormatter={(value) => `$${Math.round(Number(value))}`} />
                  <YAxis type="category" dataKey="name" stroke="#8ea3b8" width={132} />
                  <Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ background: "#0c1118", border: "1px solid #263447" }} />
                  <Legend />
                  <Bar dataKey="budget" name="Budget" fill="#334155" radius={[0, 4, 4, 0]} />
                  <Bar dataKey="actual" name="Actual" fill="#f59e0b" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="empty-chart">No active budgets for {period}</div>
            )}
          </div>
        </Panel>

        <Panel
          title="Recurring Preview"
          className="recurring-preview-panel dashboard-recurring-panel"
          action={
            <div className="dashboard-panel-actions">
              <StatusPill tone="info">{nextMonth.label}</StatusPill>
              <button className="button small" onClick={() => setView("recurring")}>
                Open
              </button>
            </div>
          }
        >
          <div className="list-stack dashboard-recurring-list">
            {upcoming.length ? (
              upcoming.map((item) => {
                const account = data.accounts.find((candidate) => candidate.id === (item.destinationAccountId || item.accountId));
                const isDeposit = recurringIsDeposit(item.transactionType);
                const kind = isDeposit ? "Deposit" : "Withdrawal";
                return (
                  <div className={`ledger-row recurring-row ${isDeposit ? "recurring-deposit" : "recurring-withdrawal"}`} key={`${item.ruleId}-${item.date}-${item.amount}-${item.destinationAccountId || item.accountId}`}>
                    <div>
                      <div className="ledger-title-row">
                        <strong>{item.ruleName}</strong>
                        <span className="recurring-kind">{kind}</span>
                      </div>
                      <span>{item.date} - {account?.name ?? "Unassigned"}</span>
                    </div>
                    <strong className="recurring-amount">{signedRecurringAmount(item.amount, isDeposit)}</strong>
                  </div>
                );
              })
            ) : (
              <div className="empty-chart">No recurring items in {nextMonth.label}</div>
            )}
          </div>
        </Panel>

        <Panel
          title="Recent Transactions"
          className="span-full"
          action={
            <button className="button small" onClick={() => setView("transactions")}>
              Add
            </button>
          }
        >
          <div className="table-wrap dashboard-table-wrap">
            <table className="dashboard-table recent-transactions-table">
              <colgroup>
                <col />
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th>Transaction</th>
                  <th>Account</th>
                  <th>Category</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {recentTransactions.map((transaction) => {
                  const account = data.accounts.find((candidate) => candidate.id === transaction.accountId);
                  return (
                    <tr key={transaction.id}>
                      <td>
                        <strong>{transaction.notes || transaction.type.replace("_", " ")}</strong>
                        <span className="muted">{transaction.date} - {transaction.type.replace("_", " ")}</span>
                      </td>
                      <td>
                        <strong>{account?.name ?? "Unassigned"}</strong>
                        <span className="muted">{account?.type ?? "No account"}</span>
                      </td>
                      <td>{data.categories.find((category) => category.id === transaction.categoryId)?.name ?? "Uncategorized"}</td>
                      <td className="numeric">{currency(transaction.amount)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
};
