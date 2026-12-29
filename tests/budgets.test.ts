import { describe, expect, it } from "vitest";
import { deleteBudgetPlan, removeBudgetAssignment, saveBudgetPlan, setBudgetAssignment } from "../server/budgets";
import { budgetForMonth, budgetPerformance } from "../src/shared/finance";
import { createEmptyData, createSeedData } from "../src/shared/seed";

describe("Reusable budgets", () => {
  const limit = { scope: "category", categoryId: "cat_groceries", amount: 200 } as const;

  it("uses the latest applicable default across years, with exact-month overrides taking precedence", () => {
    const data = createEmptyData();
    const standard = saveBudgetPlan(data, { name: "Standard", limits: [limit] });
    const holiday = saveBudgetPlan(data, { name: "Holiday", limits: [{ ...limit, amount: 500 }] });
    const reduced = saveBudgetPlan(data, { name: "Reduced", limits: [{ ...limit, amount: 125 }] });
    const applied = (period: string) => budgetForMonth(data, period).plan?.id;
    expect(applied("2026-10")).toBeUndefined();

    // Changes can be entered out of order.
    setBudgetAssignment(data, { kind: "default", period: "2027-02", planId: reduced });
    setBudgetAssignment(data, { kind: "override", period: "2026-12", planId: holiday });
    setBudgetAssignment(data, { kind: "default", period: "2026-10", planId: standard });
    setBudgetAssignment(data, { kind: "override", period: "2027-02", planId: holiday });
    expect(["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03", "2030-01"].map(applied)).toEqual([
      undefined,
      standard,
      standard,
      holiday,
      standard,
      holiday,
      reduced,
      reduced
    ]);
    expect(budgetForMonth(data, "2027-02").defaultPlan?.id).toBe(reduced);
    removeBudgetAssignment(data, "override", "2027-02");
    expect(applied("2027-02")).toBe(reduced);
    expect(applied("2026-12")).toBe(holiday);
    setBudgetAssignment(data, { kind: "default", period: "2027-02", planId: holiday });
    expect(applied("2027-03")).toBe(holiday);
    expect(data.budgetAssignments).toHaveLength(3);
    removeBudgetAssignment(data, "default", "2027-02");
    expect(applied("2027-03")).toBe(standard);
  });

  it("tracks only active limits in the selected budget against spending in the displayed month", () => {
    const data = createSeedData();
    data.budgetAssignments = [];
    const purchase = { ...data.transactions[0], type: "expense" as const, accountId: "acc_bills", categoryId: limit.categoryId };
    data.transactions = [
      { ...purchase, date: "2026-12-31", amount: 145.67 },
      { ...purchase, date: "2027-01-01", amount: 208 }
    ];
    saveBudgetPlan(data, {
      name: "Everyday",
      limits: [limit, { scope: "account", accountId: "acc_bills", amount: 750, active: false }],
      assignment: { kind: "default", period: "2026-11" }
    });
    saveBudgetPlan(data, {
      name: "Holiday",
      limits: [{ scope: "account", accountId: "acc_bills", amount: 500 }],
      assignment: { kind: "override", period: "2026-12" }
    });
    expect(budgetPerformance(data, "2026-10")).toEqual([]);
    expect(budgetPerformance(data, "2026-12")).toMatchObject([{ actual: 145.67, remaining: 354.33, budget: { scope: "account" } }]);
    expect(budgetPerformance(data, "2027-01")).toMatchObject([{ actual: 208, remaining: -8, overBudget: true, budget: { amount: 200 } }]);
  });

  it("keeps duplicate limits independent, protects assigned plans and removes omitted limits on edit", () => {
    const data = createEmptyData();
    const id = saveBudgetPlan(data, { name: "Original", limits: [limit], assignment: { period: "2026-10", kind: "default" } });
    const copy = saveBudgetPlan(data, { name: "Copy", limits: [limit, { scope: "account", accountId: "a", amount: 600 }] });
    const copied = data.budgets.find((item) => item.planId === copy)!;
    saveBudgetPlan(data, { name: "Renamed", limits: [{ ...copied, amount: 400 }] }, copy);
    expect(data.budgetPlans?.find((plan) => plan.id === copy)?.name).toBe("Renamed");
    expect(data.budgets.filter((item) => !item.deletedAt).map((item) => item.amount)).toEqual([200, 400]);
    expect(() => deleteBudgetPlan(data, id)).toThrow(/assigned/);
    deleteBudgetPlan(data, copy);
    expect(data.budgets.map((item) => item.planId)).toEqual([id]);
  });
});
