import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TrendsScreen } from "../src/components/TrendsScreen";
import { monthKey, projectedRecurringBalances, todayIso } from "../src/shared/finance";
import { createEmptyData, createSeedData } from "../src/shared/seed";

describe("Trends", () => {
  it("keeps the category month local to spending and shows saved monthly notes in read mode", () => {
    const data = createSeedData();
    data.monthlyReviews = [{ id: "review", month: monthKey(new Date()), notes: "Travel expenses", updatedAt: todayIso() }];
    const html = renderToStaticMarkup(<TrendsScreen data={data} mutate={vi.fn()} />);
    const categoryTable = html.split('aria-label="Monthly Category Comparison"')[1].split("</table>")[0];
    expect(categoryTable).toContain("Travel expenses");
    expect(categoryTable).toContain("Edit note for");
    expect(categoryTable).not.toMatch(/<textarea|MoM/);
    expect(html).toContain("Monthly Spending by Account");
    expect(html).not.toMatch(/Projected Recurring Balances|Monthly Account Comparison/);
    expect(html.split("Spending by Category")[1].split("</section>")[0]).toContain("Category Month");
  });

  it("shows signed changes for every account, with a neutral zero and a combined total", () => {
    const data = createSeedData();
    const [from, to] = data.accounts;
    to.archived = true;
    data.transactions = [{ ...data.transactions[0], accountId: from.id, date: todayIso(), amount: 10, type: "income" }];
    data.transfers = [
      {
        ...data.transfers[0],
        sourceAccountId: from.id,
        destinationAccountId: to.id,
        date: todayIso(),
        amount: 25
      }
    ];
    const html = renderToStaticMarkup(<TrendsScreen data={data} mutate={vi.fn()} />);
    const table = html.split('aria-label="Monthly Account Balance Changes"')[1].split("</table>")[0];
    expect(table).toContain(to.name + " (archived)");
    expect(table).toContain('class="numeric negative">-$15.00');
    expect(table).toContain('class="numeric positive">+$25.00');
    expect(table).toContain('data-label="Total Change" class="numeric positive">+$10.00');
    expect(table).toContain(">$0.00<");
  });

  it("handles an empty ledger and keeps recurring projections available outside the UI", () => {
    const data = createEmptyData();
    expect(renderToStaticMarkup(<TrendsScreen data={data} mutate={vi.fn()} />)).toContain("No accounts yet");
    const seed = createSeedData();
    seed.recurringRules = [
      {
        ...seed.recurringRules[0],
        startDate: todayIso(),
        amount: 125,
        accountId: seed.accounts[0].id,
        allocationRules: []
      }
    ];
    expect(projectedRecurringBalances(seed, 1)).toEqual([{ account: seed.accounts[0].name, amount: 125 }]);
  });
});
