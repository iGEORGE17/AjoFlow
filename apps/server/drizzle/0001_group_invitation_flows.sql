ALTER TABLE "groups" ADD COLUMN "inviteCode" varchar(12);--> statement-breakpoint
-- Existing groups get random codes in the same AJF-XXXXXXXX shape the API issues
-- (the first 8 hex digits of gen_random_uuid() come from a strong random source),
-- re-drawing any that collide so the unique constraint below can be added.
DO $$
BEGIN
	LOOP
		UPDATE "groups"
		SET "inviteCode" = 'AJF-' || upper(substr(gen_random_uuid()::text, 1, 8))
		WHERE "inviteCode" IS NULL
			OR "inviteCode" IN (SELECT "inviteCode" FROM "groups" GROUP BY "inviteCode" HAVING count(*) > 1);
		EXIT WHEN NOT EXISTS (SELECT 1 FROM "groups" GROUP BY "inviteCode" HAVING count(*) > 1);
	END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "groups" ALTER COLUMN "inviteCode" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "maxMembers" integer DEFAULT 12 NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "paymentMethod" varchar(16) DEFAULT 'both' NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_inviteCode_unique" UNIQUE("inviteCode");
