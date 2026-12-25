ALTER TABLE "staff_sessions" ADD COLUMN "refresh_digest" text;--> statement-breakpoint
ALTER TABLE "staff_sessions" ADD COLUMN "refresh_expires" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "staff_sessions" ADD COLUMN "device" text DEFAULT 'Android' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_sessions" ADD COLUMN "created" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_sessions" ADD CONSTRAINT "staff_sessions_refresh_digest_unique" UNIQUE("refresh_digest");