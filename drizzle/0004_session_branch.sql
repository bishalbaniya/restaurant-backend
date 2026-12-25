ALTER TABLE "staff_sessions" ADD COLUMN "selected_branch" bigint;--> statement-breakpoint
ALTER TABLE "staff_sessions" ADD COLUMN "tenant_id" bigint;
ALTER TABLE staff_sessions ADD CONSTRAINT session_branch_pair CHECK ((selected_branch IS NULL) = (tenant_id IS NULL));
--> statement-breakpoint
ALTER TABLE staff_sessions ADD CONSTRAINT session_branch_owner FOREIGN KEY(tenant_id,employee_id) REFERENCES accounts_employeeprofile(restaurant_id,id);
--> statement-breakpoint
ALTER TABLE staff_sessions ADD CONSTRAINT session_branch_tenant FOREIGN KEY(tenant_id,selected_branch) REFERENCES restaurants_branch(restaurant_id,id);
