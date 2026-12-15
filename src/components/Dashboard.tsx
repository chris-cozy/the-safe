import { useMemo } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowRight, ArrowUpRight, ListChecks } from "lucide-react";
import type { LedgerMode, ViewId } from "../App";
import type { AppData } from "../shared/types";
import {
  budgetPerformance,
  currency,
  dashboardSummary,
  monthlySpending,
  monthlySubscriptions,
  netWorthTimeline,
  nextTaxFilingDeadline,
  throughMonth
} from "../shared/finance";
import { describeEntry } from "../shared/payees";
import { EmptyState, Panel } from "./Common";
import { AccountIcon, Engraving, EntryIcon, shortDate, SignedAmount } from "./Visuals";

export function Dashboard({
  data,
  period,
  navigate
}: {
  data: AppData;
  period: string;
  navigate: (view: ViewId, mode?: LedgerMode) => void;
}) {
  const history = useMemo(() => throughMonth(data, period), [data, period]);
  const summary = useMemo(() => dashboardSummary(history, period), [history, period]);
  const timeline = useMemo(() => netWorthTimeline(data, 6, new Date(period + "-01T00:00:00")), [data, period]);
  const change = summary.netWorth - timeline[4].netWorth;
  const previous = monthlySpending(data.transactions, timeline[4].month);
  const spendingDelta = previous ? ((summary.monthlySpending - previous) / previous) * 100 : null;
  const budgets = budgetPerformance(data, period);
  const { items, total } = monthlySubscriptions(data.recurringRules, period);
  const deadline = nextTaxFilingDeadline();
  const recent = history.transactions.slice(0, 7);
  const entries = history.transactions.filter((t) => t.date.startsWith(period));
  const unreviewed = entries.filter((t) => !t.reviewed).length;
  const reviewLink = (
    <button className="review-link" disabled={!unreviewed} onClick={() => navigate("transactions", "review")}>
      <ListChecks size={21} />
      {unreviewed
        ? unreviewed + (unreviewed === 1 ? " entry" : " entries") + " to review"
        : entries.length
          ? "All entries reviewed"
          : "No entries this month"}
      {!!unreviewed && <ArrowRight size={18} />}
    </button>
  );
  const accountName = (id?: string) => data.accounts.find((a) => a.id === id)?.name ?? "Unassigned";
  return (
    <div className="overview">
      <section className="hero">
        <Engraving />
        <span>Net worth</span>
        <div className="display-amount">{currency(summary.netWorth)}</div>
        <div className="change">
          <strong className={change < 0 ? "negative" : "accent"}>
            {change >= 0 ? "↗ +" : "↘ "}
            {currency(change)}
          </strong>
          <span>this month</span>
        </div>
        <div className="hero-chart">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={timeline} margin={{ top: 10, left: 14, right: 15, bottom: 0 }}>
              <defs>
                <linearGradient id="worth-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity=".33" />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity=".01" />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="month"
                tickLine={false}
                axisLine={false}
                stroke="#9fb4c9"
                interval={0}
                fontSize={12}
                tickFormatter={(value) => new Date(value + "-01T00:00:00").toLocaleDateString("en-US", { month: "short" })}
              />
              <YAxis hide domain={["auto", "auto"]} />
              <Tooltip formatter={(value) => [currency(Number(value)), "Net worth"]} />
              <Area
                dataKey="netWorth"
                type="monotone"
                stroke="var(--accent)"
                strokeWidth={3}
                fill="url(#worth-fill)"
                isAnimationActive={false}
                dot={({ cx, cy, index }) => (
                  <circle key={index} cx={cx} cy={cy} r={index === 5 ? 5 : 0} fill="#fff" stroke="var(--accent)" strokeWidth="3" />
                )}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div className="cash-strip">
          <div>
            Income<strong>{currency(summary.monthlyIncome)}</strong>
          </div>
          <div>
            Spending<strong>{currency(summary.monthlySpending)}</strong>
          </div>
          <div>
            Saved<strong>{currency(summary.monthlyIncome - summary.monthlySpending)}</strong>
          </div>
        </div>
      </section>
      <div className="mobile-review">{reviewLink}</div>
      <Panel
        title="Accounts"
        className="overview-accounts"
        action={
          <button aria-label="Manage accounts" onClick={() => navigate("accounts")}>
            <ArrowUpRight />
          </button>
        }
      >
        <div className="overview-list">
          {summary.balances
            .filter((a) => !a.archived)
            .map((a) => (
              <div className="summary-row" key={a.accountId}>
                <AccountIcon type={a.type} />
                <span>{a.accountName}</span>
                <strong className="numeric">{currency(a.balance)}</strong>
              </div>
            ))}
          {!summary.balances.some((a) => !a.archived) && (
            <button className="text-btn" onClick={() => navigate("accounts")}>
              Add your first account
            </button>
          )}
        </div>
        {reviewLink}
      </Panel>
      <Panel
        title="Recent transactions"
        className="overview-entries"
        action={
          <button className="text-btn" onClick={() => navigate("transactions", "history")}>
            View all <ArrowRight size={17} />
          </button>
        }
      >
        <div className="overview-list">
          {recent.map((t) => {
            const account = accountName(t.accountId);
            const category = data.categories.find((c) => c.id === t.categoryId)?.name ?? "Uncategorized";
            return (
              <div className="summary-row" key={t.id}>
                <EntryIcon data={data} entry={t} />
                <div>
                  <strong>{describeEntry(data, t)}</strong>
                  {t.payeeId && t.notes && <small>{t.notes}</small>}
                  <small>
                    {shortDate(t.date)}
                    {t.date.slice(0, 4) !== period.slice(0, 4) && ", " + t.date.slice(0, 4)}
                    {account !== category && <span className="mobile-account"> · {account}</span>} · {category}
                  </small>
                </div>
                <span className="entry-account">{account}</span>
                <SignedAmount entry={t} />
              </div>
            );
          })}
          {!recent.length && (
            <EmptyState title="No transactions through this month" detail="Record a transaction or select another month." />
          )}
        </div>
      </Panel>
      <Panel
        title="Monthly Subscriptions"
        className="subscriptions"
        action={
          <button aria-label="Manage subscriptions" onClick={() => navigate("recurring")}>
            <ArrowUpRight />
          </button>
        }
      >
        <div className="overview-list">
          {items.map(({ rule, date }) => (
            <div key={rule.id} className="summary-row">
              <span className="due">{shortDate(date)}</span>
              <div>
                {rule.name}
                <small>{rule.allocationRules.length ? "Split across " + rule.allocationRules.length : accountName(rule.accountId)}</small>
              </div>
              <strong className="numeric">{currency(rule.amount)}</strong>
            </div>
          ))}
          {!items.length && <EmptyState title="No monthly subscriptions" detail="Monthly expense rules appear here." />}
        </div>
        <div className="summary-row subscription-total">
          <span>
            Monthly total<small>Projected only</small>
          </span>
          <strong>{currency(total)}</strong>
        </div>
      </Panel>
      <Panel
        title="Budget vs. actual"
        action={
          <button className="text-btn" onClick={() => navigate("budgets")}>
            Budgets <ArrowRight size={16} />
          </button>
        }
      >
        {budgets.map((item) => (
          <div className="budget-line" key={item.budget.id}>
            <div>
              {item.account?.name ?? item.category?.name ?? "Unassigned"}{" "}
              <small>{item.budget.scope === "account" ? "Account" : "Category"}</small>
            </div>
            <span className={item.overBudget ? "negative" : ""}>
              {currency(item.actual)} / {currency(item.budget.amount)}
            </span>
            <progress max="100" value={item.percentUsed} className={item.overBudget ? "over" : ""} />
          </div>
        ))}
        {!budgets.length && (
          <button className="text-btn" onClick={() => navigate("budgets")}>
            Set a budget for this month
          </button>
        )}
      </Panel>
      <Panel title="Monthly details">
        <div className="summary-lines">
          <div>
            Savings rate<strong>{summary.savingsRate.toFixed(1)}%</strong>
          </div>
          <div>
            Refunds<strong>{currency(summary.monthlyRefunds)}</strong>
          </div>
          <div>
            Spending vs. last month<strong>{spendingDelta === null ? "No prior data" : spendingDelta.toFixed(1) + "%"}</strong>
          </div>
          <div>
            Accounts to reconcile
            <button className="text-btn" onClick={() => navigate("accounts")}>
              {summary.unreconciledAccounts} <ArrowRight size={15} />
            </button>
          </div>
          <div>
            <span>
              Next tax deadline<small>{deadline.daysUntil} days away</small>
            </span>
            <button className="text-btn" onClick={() => navigate("tax")}>
              {deadline.date}
            </button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
