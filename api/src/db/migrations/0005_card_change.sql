CREATE TABLE "web_sign_in_nonce" (
	"nonce_hash" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "web_subscription" ADD COLUMN "replaces_id" uuid;--> statement-breakpoint
ALTER TABLE "web_subscription" ADD COLUMN "replaced_by_id" uuid;--> statement-breakpoint
CREATE INDEX "web_sign_in_nonce_expires" ON "web_sign_in_nonce" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "web_subscription" ADD CONSTRAINT "web_subscription_replaces_id_web_subscription_id_fk" FOREIGN KEY ("replaces_id") REFERENCES "public"."web_subscription"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web_subscription" ADD CONSTRAINT "web_subscription_replaced_by_id_web_subscription_id_fk" FOREIGN KEY ("replaced_by_id") REFERENCES "public"."web_subscription"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "web_subscription_replaces" ON "web_subscription" USING btree ("replaces_id");