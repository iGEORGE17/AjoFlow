// Works out a contribution plan's next due date: the first due date on or
// after today. Dates are calendar dates (YYYY-MM-DD) with no time of day.

export type PlanFrequency = "daily" | "weekly" | "biweekly" | "monthly" | "custom";

export interface PlanSchedule {
  frequency: PlanFrequency;
  /** The first day of the plan. */
  startDate: string;
  /** Day of the month that monthly contributions fall due. */
  dueDay: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const STEP_DAYS: Partial<Record<PlanFrequency, number>> = { daily: 1, weekly: 7, biweekly: 14 };

/** Today's date where AjoFlow's groups are (Nigeria, UTC+1 all year). */
export function todayInLagos(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(now);
}

const toUtc = (date: string): number => Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
const toDate = (time: number): string => new Date(time).toISOString().slice(0, 10);

/** The `dueDay` of the given month, moved back to the last day in short months. */
function monthlyDueDate(year: number, month: number, dueDay: number): number {
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(dueDay, daysInMonth));
}

/**
 * The plan's next due date on or after `today`, or null for a custom plan
 * whose start has passed (its later due dates aren't on a fixed cycle).
 *
 * - daily, weekly, biweekly: the start date, then every 1, 7 or 14 days.
 * - monthly: `dueDay` of each month, from the first one on or after the start.
 * - custom: the start date.
 */
export function nextDueDate(plan: PlanSchedule, today: string): string | null {
  const start = toUtc(plan.startDate);
  const from = Math.max(start, toUtc(today));

  const step = STEP_DAYS[plan.frequency];
  if (step !== undefined) {
    const periods = Math.ceil((from - start) / (step * DAY_MS));
    return toDate(start + periods * step * DAY_MS);
  }

  if (plan.frequency === "monthly") {
    const fromDate = new Date(from);
    let year = fromDate.getUTCFullYear();
    let month = fromDate.getUTCMonth();
    let due = monthlyDueDate(year, month, plan.dueDay);
    if (due < from) {
      month += 1;
      if (month === 12) {
        month = 0;
        year += 1;
      }
      due = monthlyDueDate(year, month, plan.dueDay);
    }
    return toDate(due);
  }

  return start >= toUtc(today) ? plan.startDate.slice(0, 10) : null;
}
