CREATE TABLE "admin_access_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"outcome" text NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"status" integer NOT NULL,
	"code" text,
	"admin_id" uuid,
	"email_encrypted" text,
	"ip" text,
	"user_agent" text,
	"hits" integer DEFAULT 1 NOT NULL,
	"last_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "admin_access_log" ADD CONSTRAINT "admin_access_log_admin_id_admin_account_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_access_log_at" ON "admin_access_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "admin_access_log_outcome" ON "admin_access_log" USING btree ("outcome","at");--> statement-breakpoint
CREATE INDEX "admin_access_log_ip" ON "admin_access_log" USING btree ("ip","last_at");