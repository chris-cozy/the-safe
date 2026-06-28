import { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AppData } from "../shared/types";
import { currency, monthlyCashFlow, netWorthTimeline, recurringPreview, spendingByCategory, taxRelevantTransactions } from "../shared/finance";
import { Field, MetricCard, Panel } from "./Common";

export const TrendsScreen = ({ data }: { data: AppData }) => {
  const [months, setMonths] = useState(12);
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const netWorth = useMemo(() => netWorthTimeline(data, months), [data, months]);
  const cashFlow = useMemo(() => monthlyCashFlow(data, months), [data, months]);
  const spending = useMemo(() => spendingByCategory(data, period), [data, period]);
  const taxTotal = taxRelevantTransactions(data, new Date(`${period}-01T00:00:00`).getFullYear()).reduce((sum, transaction) => sum + transaction.amount, 0);
  const projections = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of recurringPreview(data.recurringRules, 90)) {
      const accountId = item.destinationAccountId || item.accountId || "unassigned";
      totals.set(accountId, (totals.get(accountId) ?? 0) + item.amount);
    }
    return Array.from(totals.entries()).map(([accountId, amount]) => ({
      account: data.accounts.find((item) => item.id === accountId)?.name ?? "Unassigned",
      amount: Number(amount.toFixed(2))
    }));
  }, [data]);

  const incomeTotal = cashFlow.reduce((sum, item) => sum + item.income, 0);
  const spendingTotal = cashFlow.reduce((sum, item) => sum + item.spending, 0);

  return (
    <div className="screen-stack">
      <div className="toolbar-panel">
        <Field label="Range">
          <select value={months} onChange={(event) => setMonths(Number(event.target.value))}>
            <option value={1}>Current month</option>
            <option value={3}>Last 3 months</option>
            <option value={6}>Last 6 months</option>
            <option value={12}>Last 12 months</option>
          </select>
        </Field>
        <Field label="Category Month">
          <input type="month" value={period} onChange={(event) => setPeriod(event.target.value)} />
        </Field>
      </div>

      <div className="metric-grid">
        <MetricCard label="Range income" value={incomeTotal} tone="green" />
        <MetricCard label="Range spending" value={spendingTotal} tone="amber" />
        <MetricCard label="Net cash flow" value={incomeTotal - spendingTotal} tone="teal" />
        <MetricCard label="Tax-marked total" value={taxTotal} tone="magenta" />
      </div>

      <div className="dashboard-grid">
        <Panel title="Net Worth Trend" className="span-full trends-net-worth-panel">
          <div className="chart-box trends-net-worth-chart">
            <ResponsiveContainer width="100%" height={320}>
              <AreaChart data={netWorth} margin={{ top: 14, right: 28, left: 10, bottom: 12 }}>
                <defs>
                  <linearGradient id="netWorthFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.42} />
                    <stop offset="95%" stopColor="#22d3ee" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#24303d" strokeDasharray="4 8" vertical={false} />
                <XAxis dataKey="month" stroke="#8ea3b8" tickLine={false} axisLine={{ stroke: "#334155" }} tickMargin={12} minTickGap={18} />
                <YAxis
                  stroke="#8ea3b8"
                  tickLine={false}
                  axisLine={{ stroke: "#334155" }}
                  tickMargin={10}
                  width={68}
                  tickFormatter={(value) => `$${Math.round(Number(value) / 1000)}k`}
                />
                <Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ background: "#0c1118", border: "1px solid #263447" }} />
                <Area type="monotone" dataKey="netWorth" stroke="#22d3ee" fill="url(#netWorthFill)" strokeWidth={3} dot={false} activeDot={{ r: 5 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Income Vs Spending" className="span-2">
          <div className="chart-box">
            <ResponsiveContainer width="100%" height={270}>
              <BarChart data={cashFlow}>
                <CartesianGrid stroke="#24303d" />
                <XAxis dataKey="month" stroke="#8ea3b8" />
                <YAxis stroke="#8ea3b8" />
                <Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ background: "#0c1118", border: "1px solid #263447" }} />
                <Bar dataKey="income" fill="#34d399" radius={[4, 4, 0, 0]} />
                <Bar dataKey="spending" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Savings Rate">
          <div className="chart-box compact">
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={cashFlow}>
                <CartesianGrid stroke="#24303d" />
                <XAxis dataKey="month" stroke="#8ea3b8" />
                <YAxis stroke="#8ea3b8" />
                <Tooltip formatter={(value) => `${Number(value).toFixed(1)}%`} contentStyle={{ background: "#0c1118", border: "1px solid #263447" }} />
                <Line dataKey="savingsRate" stroke="#f472b6" strokeWidth={3} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Spending By Category" className="trends-category-panel">
          <div className="table-wrap trends-category-table-wrap">
            <table className="trends-category-table">
              <colgroup>
                <col />
                <col className="trends-category-amount-col" />
              </colgroup>
              <tbody>
                {spending.map((item) => (
                  <tr key={item.categoryId}>
                    <td>{item.name}</td>
                    <td className="numeric">{currency(item.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Projected Recurring Balances" className="span-2">
          <div className="chart-box compact">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={projections} margin={{ top: 8, right: 22, left: 6, bottom: 4 }}>
                <CartesianGrid stroke="#24303d" />
                <XAxis dataKey="account" stroke="#8ea3b8" />
                <YAxis stroke="#8ea3b8" />
                <Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ background: "#0c1118", border: "1px solid #263447" }} />
                <Bar dataKey="amount" fill="#60a5fa" radius={[4, 4, 0, 0]} barSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>
    </div>
  );
};
