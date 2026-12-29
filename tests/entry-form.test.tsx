import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EntryForm, type Entry } from "../src/components/EntryForm";
import { todayIso } from "../src/shared/finance";
import { incomeSourceInput, incomeSourceOptions } from "../src/shared/incomeSources";
import { createEmptyData, createSeedData } from "../src/shared/seed";
import type { AppData } from "../src/shared/types";

function renderEntry(data: AppData, entry?: Entry, inline = true) {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  return renderToStaticMarkup(
    <EntryForm data={data} entry={entry} mutate={vi.fn()} onClose={vi.fn()} onNext={vi.fn()} inline={inline} />
  );
}

describe("Add entry", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows one type picker with all six choices and no review fields", () => {
    const html = renderEntry(createEmptyData());
    for (const name of ["Expense", "Income", "Transfer", "Refund", "Adjustment", "Investment contribution"]) {
      expect(html).toContain(`>${name}<`);
    }
    expect(html).not.toMatch(/More details|Tax relevant|Reviewed|Reconciled|Tags|>Type</);
    expect(html).toContain(`type="date" value="${todayIso()}"`);
  });

  it("uses creation order across transactions and transfers, even when entering older dates", () => {
    const data = createSeedData();
    const [transaction] = data.transactions;
    data.transactions = [
      { ...transaction, date: "2026-09-20", createdAt: "2026-10-01T12:00:00Z", updatedAt: "2026-11-01T12:00:00Z" },
      { ...transaction, date: "2026-08-01", createdAt: "2026-10-03T12:00:00Z" }
    ];
    data.transfers = [{ ...data.transfers[0], date: "2026-07-01", createdAt: "2026-10-02T12:00:00Z" }];
    expect(renderEntry(data)).toContain('type="date" value="2026-08-01"');
    data.transfers[0].createdAt = "2026-10-04T12:00:00Z";
    expect(renderEntry(data, undefined, false)).toContain('type="date" value="2026-07-01"');
  });

  it("keeps the original date, tags and controls when reviewing existing entries", () => {
    const data = createSeedData();
    const original = { ...data.transactions[0], date: "2024-06-30", reviewed: false };
    const html = renderEntry(data, { kind: "transaction", original });
    expect(html).toContain('type="date" value="2024-06-30"');
    for (const name of ["Review entry", "Tax relevant", "Reviewed", "Reconciled", "Tags"]) {
      expect(html).toContain(name);
    }
  });

  it("uses the searchable select-or-create control for income sources", () => {
    const data = createSeedData();
    const original = data.transactions.find((item) => item.type === "income")!;
    const html = renderEntry(data, { kind: "transaction", original });
    expect(html).toContain(">Income source</label>");
    expect(html).toContain('role="combobox"');
    expect(html).toContain('placeholder="Select or add"');
    expect(html).toContain(`value="${original.incomeSource}"`);
    expect(html).not.toMatch(/datalist|>Payee<\/label>/);
  });

  it("reuses income sources across accounts and split deposits while allowing new names", () => {
    const data = createSeedData();
    const income = data.transactions.find((item) => item.type === "income")!;
    const options = incomeSourceOptions([
      { ...income, incomeSource: "Main Job", depositGroupId: "split" },
      { ...income, incomeSource: "main  JOB", accountId: "another", depositGroupId: "split" },
      { ...income, incomeSource: "Client" },
      { ...income, incomeSource: "Old", deletedAt: "2026-12-15" },
      { ...income, incomeSource: "   " },
      { ...income, type: "expense", incomeSource: "Ignore" }
    ]);
    expect(options.map((option) => option.name)).toEqual(["Client", "Main Job"]);
    expect(incomeSourceInput(options, " MAIN job ")).toBe("Main Job");
    expect(incomeSourceInput(options, " New  Client ")).toBe("New Client");
    expect(incomeSourceInput(options, "main  JOB", "main  JOB")).toBe("main  JOB");
    expect(incomeSourceInput(options, "")).toBe("");
  });
});
