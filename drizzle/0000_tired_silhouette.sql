CREATE TABLE "staff_logins" (
	"employee_id" bigint PRIMARY KEY NOT NULL,
	"restaurant_id" bigint NOT NULL,
	"username" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" bigint NOT NULL,
	"digest" text NOT NULL,
	"auth_version" bigint NOT NULL,
	"expires" timestamp with time zone NOT NULL,
	CONSTRAINT "staff_sessions_digest_unique" UNIQUE("digest")
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"restaurant_id" bigint PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	CONSTRAINT "workspaces_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "staff_logins" ADD CONSTRAINT "staff_logins_restaurant_id_workspaces_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."workspaces"("restaurant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_sessions" ADD CONSTRAINT "staff_sessions_employee_id_staff_logins_employee_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."staff_logins"("employee_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_username" ON "staff_logins" USING btree ("restaurant_id",lower("username"));--> statement-breakpoint
CREATE INDEX "session_owner" ON "staff_sessions" USING btree ("employee_id");
--> statement-breakpoint
ALTER TABLE workspaces ADD FOREIGN KEY (restaurant_id) REFERENCES restaurants_restaurant(id);
ALTER TABLE accounts_employeeprofile ADD UNIQUE (restaurant_id,id);
ALTER TABLE staff_logins ADD FOREIGN KEY (restaurant_id,employee_id) REFERENCES accounts_employeeprofile(restaurant_id,id);
ALTER TABLE workspaces ADD CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
CREATE FUNCTION revoke_suspended() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='SUSPENDED' THEN
 DELETE FROM staff_sessions USING staff_logins WHERE staff_sessions.employee_id=staff_logins.employee_id AND staff_logins.restaurant_id=NEW.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER suspend_staff AFTER UPDATE OF status ON restaurants_restaurant FOR EACH ROW EXECUTE FUNCTION revoke_suspended();
CREATE INDEX kitchen_active ON orders_orderitem(station,order_id) WHERE NOT is_deleted AND status IN ('pending','preparing');
