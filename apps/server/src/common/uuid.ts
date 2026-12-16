import { BadRequestException, Param, type PipeTransform, Query } from "@nestjs/common";
import { isUUID } from "class-validator";

/**
 * Rejects values that aren't UUIDs with a 400 before they reach the database,
 * where Postgres would fail on the uuid cast. Optional values may be absent or
 * empty (`?groupId=`), which count as not given.
 */
class UuidPipe implements PipeTransform<unknown, string | undefined> {
  constructor(
    private readonly name: string,
    private readonly optional: boolean,
  ) {}

  transform(value: unknown): string | undefined {
    if (this.optional && (value === undefined || value === "")) return undefined;
    if (typeof value === "string" && isUUID(value)) return value;
    throw new BadRequestException({
      code: "INVALID_ID",
      message: `${this.name} must be a valid UUID.`,
    });
  }
}

/** A route parameter that must be a UUID, e.g. `@IdParam() id: string` for `:id`. */
export const IdParam = (name = "id") => Param(name, new UuidPipe(name, false));

/** An optional query parameter that must be a UUID when given. */
export const OptionalIdQuery = (name: string) => Query(name, new UuidPipe(name, true));
