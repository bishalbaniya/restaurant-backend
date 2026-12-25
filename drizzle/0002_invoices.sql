CREATE TABLE "invoices" (
	"bill_id" bigint PRIMARY KEY NOT NULL,
	"restaurant_id" bigint NOT NULL,
	"branch_id" bigint NOT NULL,
	"number" text NOT NULL,
	"issued" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_requests" (
	"restaurant_id" bigint NOT NULL,
	"branch_id" bigint NOT NULL,
	"bill_id" bigint NOT NULL,
	"request" uuid NOT NULL,
	"employee_id" bigint NOT NULL,
	"fingerprint" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_restaurant_id_workspaces_restaurant_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."workspaces"("restaurant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_number" ON "invoices" USING btree ("restaurant_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "branch_invoice" ON "invoices" USING btree ("restaurant_id","branch_id","bill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_request_scope" ON "payment_requests" USING btree ("restaurant_id","request");
--> statement-breakpoint
ALTER TABLE restaurants_branch ADD UNIQUE (restaurant_id,id);
ALTER TABLE invoices ADD FOREIGN KEY (restaurant_id,branch_id) REFERENCES restaurants_branch(restaurant_id,id);
ALTER TABLE invoices ADD FOREIGN KEY (bill_id) REFERENCES orders_bill(id);
ALTER TABLE payment_requests ADD FOREIGN KEY (restaurant_id,branch_id,bill_id) REFERENCES invoices(restaurant_id,branch_id,bill_id);
ALTER TABLE payment_requests ADD FOREIGN KEY (restaurant_id,employee_id) REFERENCES accounts_employeeprofile(restaurant_id,id);
ALTER TABLE payment_requests ADD FOREIGN KEY (restaurant_id,request) REFERENCES payments_paymentrecord(restaurant_id,request_id) DEFERRABLE INITIALLY DEFERRED;
CREATE TRIGGER immutable_invoice BEFORE UPDATE OR DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION baresto_immutable();
CREATE TRIGGER immutable_request BEFORE UPDATE OR DELETE ON payment_requests FOR EACH ROW EXECUTE FUNCTION baresto_immutable();
CREATE INDEX branch_invoice_history ON invoices(restaurant_id,branch_id,issued DESC);
