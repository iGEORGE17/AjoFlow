// Column sets that shape API responses. Responses never include foreign-key
// columns (related records are nested objects instead) and never include
// password hashes.
//
// Use them in relational queries (`columns: groupColumns`) and with omit() on
// rows returned by insert/update.

export const userColumns = { passwordHash: false } as const;
/** The short user summary used in lists. */
export const userSummaryColumns = {
  id: true,
  fullName: true,
  email: true,
  phone: true,
} as const;
export const businessColumns = { ownerId: false } as const;
export const businessMembershipColumns = { businessId: false, userId: false } as const;
export const groupColumns = { businessId: false, createdById: false } as const;
export const groupMemberColumns = { groupId: false, userId: false } as const;
export const planColumns = { groupId: false } as const;
export const dueColumns = { groupId: false, planId: false, memberId: false } as const;
export const contributionColumns = {
  businessId: false,
  groupId: false,
  memberId: false,
  dueId: false,
  recordedById: false,
} as const;
export const scheduleColumns = { groupId: false, memberId: false } as const;
export const payoutRecordColumns = { scheduleId: false, recordedById: false } as const;

/** Removes the columns a column set excludes from a plain row. */
export function omit<T extends object, K extends keyof T>(
  row: T,
  excluded: { readonly [P in K]: false },
): Omit<T, K> {
  const result = { ...row };
  for (const key of Object.keys(excluded) as K[]) {
    delete result[key];
  }
  return result;
}
