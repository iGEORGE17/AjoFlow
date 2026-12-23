CREATE TABLE "notification_preferences" (
	"userId" uuid PRIMARY KEY NOT NULL,
	"muted" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification_preferences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "settlementBankName" varchar(80);--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "settlementAccountNumber" varchar(20);--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "settlementAccountName" varchar(160);--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD COLUMN "userAgent" varchar(300);--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;