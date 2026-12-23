import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextDueDate, planPeriods, type PlanSchedule, todayInLagos } from "../src/contributions/next-due-date.js";

const plan = (frequency: PlanSchedule["frequency"], startDate: string, dueDay = 1): PlanSchedule => ({
  frequency,
  startDate,
  dueDay,
});

describe("nextDueDate", () => {
  it("is the start date while the plan hasn't started", () => {
    for (const frequency of ["daily", "weekly", "biweekly", "custom"] as const) {
      assert.equal(nextDueDate(plan(frequency, "2027-01-10"), "2026-12-18"), "2027-01-10", frequency);
    }
  });

  it("is today on a due day", () => {
    assert.equal(nextDueDate(plan("weekly", "2026-12-04"), "2026-12-18"), "2026-12-18");
    assert.equal(nextDueDate(plan("monthly", "2026-10-18", 18), "2026-12-18"), "2026-12-18");
  });

  it("moves daily, weekly and biweekly plans forward by their cycle", () => {
    assert.equal(nextDueDate(plan("daily", "2026-12-01"), "2026-12-18"), "2026-12-18");
    assert.equal(nextDueDate(plan("weekly", "2026-12-01"), "2026-12-18"), "2026-12-22");
    assert.equal(nextDueDate(plan("biweekly", "2026-11-20"), "2026-12-18"), "2026-12-18");
    assert.equal(nextDueDate(plan("biweekly", "2026-11-21"), "2026-12-18"), "2026-12-19");
  });

  it("uses the due day of the month for monthly plans", () => {
    // Before the start: the first due day on or after the start date.
    assert.equal(nextDueDate(plan("monthly", "2027-01-01", 5), "2026-12-18"), "2027-01-05");
    assert.equal(nextDueDate(plan("monthly", "2027-01-10", 5), "2026-12-18"), "2027-02-05");
    // After the start: this month's due day if still ahead, else next month's.
    assert.equal(nextDueDate(plan("monthly", "2026-06-01", 25), "2026-12-18"), "2026-12-25");
    assert.equal(nextDueDate(plan("monthly", "2026-06-01", 5), "2026-12-18"), "2027-01-05");
  });

  it("never falls before the start date", () => {
    // Starts on the 30th with a due day capped at 28: the first due date is next month's.
    assert.equal(nextDueDate(plan("monthly", "2027-01-30", 28), "2026-12-18"), "2027-02-28");
  });

  it("uses the last day of short months", () => {
    assert.equal(nextDueDate(plan("monthly", "2027-01-31", 31), "2027-02-01"), "2027-02-28");
    assert.equal(nextDueDate(plan("monthly", "2028-01-31", 31), "2028-02-01"), "2028-02-29");
  });

  it("has no next date for a custom plan that has started", () => {
    assert.equal(nextDueDate(plan("custom", "2026-12-01"), "2026-12-18"), null);
  });
});

describe("todayInLagos", () => {
  it("uses Nigerian time, which is an hour ahead of UTC", () => {
    assert.equal(todayInLagos(new Date("2026-12-18T22:59:00Z")), "2026-12-18");
    assert.equal(todayInLagos(new Date("2026-12-18T23:00:00Z")), "2026-12-19");
  });
});

describe("planPeriods", () => {
  it("lists monthly periods on the due day, moved back in short months", () => {
    assert.deepEqual(planPeriods(plan("monthly", "2026-12-15", 31), "2027-03-31"), [
      { periodStart: "2026-12-15", dueDate: "2026-12-31" },
      { periodStart: "2027-01-01", dueDate: "2027-01-31" },
      { periodStart: "2027-02-01", dueDate: "2027-02-28" },
      { periodStart: "2027-03-01", dueDate: "2027-03-31" },
    ]);
  });

  it("starts monthly plans at the first due day on or after the start", () => {
    assert.deepEqual(planPeriods(plan("monthly", "2026-12-20", 5), "2027-02-04"), [
      { periodStart: "2026-12-20", dueDate: "2027-01-05" },
    ]);
  });

  it("agrees with nextDueDate", () => {
    const monthly = plan("monthly", "2026-07-01", 5);
    const periods = planPeriods(monthly, "2027-01-31");
    assert.equal(periods.find((period) => period.dueDate >= "2026-12-18")?.dueDate, nextDueDate(monthly, "2026-12-18"));
    const weekly = plan("weekly", "2026-12-01");
    assert.equal(planPeriods(weekly, "2026-12-31").find((period) => period.dueDate >= "2026-12-18")?.dueDate, nextDueDate(weekly, "2026-12-18"));
  });

  it("steps daily, weekly and biweekly plans by their cycle", () => {
    assert.deepEqual(planPeriods(plan("weekly", "2026-12-01"), "2026-12-15").map((period) => period.dueDate), ["2026-12-01", "2026-12-08", "2026-12-15"]);
    assert.deepEqual(planPeriods(plan("biweekly", "2026-12-01"), "2026-12-28").map((period) => period.periodStart), ["2026-12-01", "2026-12-15"]);
    assert.equal(planPeriods(plan("daily", "2026-12-01"), "2026-12-10").length, 10);
  });

  it("gives custom plans one period, and nothing before the start", () => {
    assert.deepEqual(planPeriods(plan("custom", "2026-12-10"), "2027-06-01"), [{ periodStart: "2026-12-10", dueDate: "2026-12-10" }]);
    assert.deepEqual(planPeriods(plan("weekly", "2027-01-10"), "2026-12-18"), []);
  });
});
