import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nextDueDate, type PlanSchedule, todayInLagos } from "../src/contributions/next-due-date.js";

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
