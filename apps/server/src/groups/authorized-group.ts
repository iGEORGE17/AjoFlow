import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import type { BusinessesService } from "../businesses/businesses.service.js";
import { businessColumns, groupColumns } from "../database/columns.js";
import type { DbExecutor } from "../database/database.module.js";
import { groupMembers, groups } from "../database/schema.js";

/**
 * Loads a group with its business and checks the user may act on it.
 *
 * With `roles`, the user needs one of those roles in the group's business.
 * Without, any active business membership or active group membership is enough.
 */
export async function findAuthorizedGroup(
  db: DbExecutor,
  businessPolicy: BusinessesService,
  userId: string,
  groupId: string,
  roles?: string[],
) {
  const group = await db.query.groups.findFirst({
    columns: groupColumns,
    where: eq(groups.id, groupId),
    with: { business: { columns: businessColumns } },
  });
  if (!group) throw new NotFoundException({ code: "GROUP_NOT_FOUND", message: "Group not found." });

  if (roles) {
    await businessPolicy.requireRole(userId, group.business.id, roles);
    return group;
  }

  if (await businessPolicy.hasActiveMembership(userId, group.business.id)) return group;

  const membership = await db.query.groupMembers.findFirst({
    columns: { id: true },
    where: and(
      eq(groupMembers.groupId, groupId),
      eq(groupMembers.userId, userId),
      eq(groupMembers.status, "active"),
    ),
  });
  if (!membership) {
    throw new ForbiddenException({
      code: "GROUP_ACCESS_DENIED",
      message: "You do not have access to this group.",
    });
  }
  return group;
}
