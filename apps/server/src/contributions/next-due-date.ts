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

export interface PlanPeriod {
  /** Identifies the period (unique per plan and member). */
  periodStart: string;
  dueDate: string;
}

/**
 * The plan's periods whose due date is on or before `until`, in order. Due
 * dates follow the same rules as `nextDueDate`:
 *
 * - daily, weekly, biweekly: the start date, then every 1, 7 or 14 days. A
 *   period starts on its due date.
 * - monthly: `dueDay` of each month, from the first one on or after the start.
 *   The first period starts on the start date, later ones on the 1st of their
 *   due month.
 * - custom: one period, due on the start date.
 */
export function planPeriods(plan: PlanSchedule, until: string, limit = 1000): PlanPeriod[] {
  const periods: PlanPeriod[] = [];
  const start = toUtc(plan.startDate);
  const last = toUtc(until);

  const step = STEP_DAYS[plan.frequency];
  if (step !== undefined) {
    for (let time = start; time <= last && periods.length < limit; time += step * DAY_MS) {
      periods.push({ periodStart: toDate(time), dueDate: toDate(time) });
    }
    return periods;
  }

  if (plan.frequency === "monthly") {
    const startDate = new Date(start);
    let year = startDate.getUTCFullYear();
    let month = startDate.getUTCMonth();
    if (monthlyDueDate(year, month, plan.dueDay) < start) month += 1;
    while (periods.length < limit) {
      const due = monthlyDueDate(year, month, plan.dueDay);
      if (due > last) break;
      const firstOfMonth = new Date(due);
      firstOfMonth.setUTCDate(1);
      periods.push({
        periodStart: periods.length === 0 ? plan.startDate.slice(0, 10) : toDate(firstOfMonth.getTime()),
        dueDate: toDate(due),
      });
      month += 1;
    }
    return periods;
  }

  return start <= last ? [{ periodStart: plan.startDate.slice(0, 10), dueDate: plan.startDate.slice(0, 10) }] : [];
}

/** The calendar date `days` after (or before) `date`. */
export function addDays(date: string, days: number): string {
  return toDate(toUtc(date) + days * DAY_MS);
}
