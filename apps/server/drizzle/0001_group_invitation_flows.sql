ALTER TABLE "groups" ADD COLUMN "inviteCode" varchar(12);--> statement-breakpoint
WITH numbered_groups AS (
	SELECT "id", row_number() OVER (ORDER BY "id") AS sequence
	FROM "groups"
)
UPDATE "groups" AS existing_group
SET "inviteCode" = 'AJF-' || lpad(to_hex(numbered_groups.sequence), 8, '0')
FROM numbered_groups
WHERE existing_group."id" = numbered_groups."id" AND existing_group."inviteCode" IS NULL;--> statement-breakpoint
ALTER TABLE "groups" ALTER COLUMN "inviteCode" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "maxMembers" integer DEFAULT 12 NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "paymentMethod" varchar(16) DEFAULT 'both' NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_inviteCode_unique" UNIQUE("inviteCode");
