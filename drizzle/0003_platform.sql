CREATE TABLE "login_attempts" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"started" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_operators" (
	"username" text PRIMARY KEY NOT NULL,
	"last_step" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_audit" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"action" text NOT NULL,
	"restaurant_id" bigint,
	"reason" text NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_sessions" (
	"digest" text PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"version" text NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "platform_audit" ADD CONSTRAINT "platform_audit_username_platform_operators_username_fk" FOREIGN KEY ("username") REFERENCES "public"."platform_operators"("username") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_audit" ADD CONSTRAINT "platform_audit_restaurant_id_workspaces_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."workspaces"("restaurant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_sessions" ADD CONSTRAINT "platform_sessions_username_platform_operators_username_fk" FOREIGN KEY ("username") REFERENCES "public"."platform_operators"("username") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "platform_activity" ON "platform_audit" USING btree ("restaurant_id","created");
--> statement-breakpoint
CREATE TRIGGER platform_audit_immutable BEFORE UPDATE OR DELETE ON platform_audit FOR EACH ROW EXECUTE FUNCTION baresto_immutable();
