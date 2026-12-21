ALTER TABLE "web_subscription" ADD COLUMN "payment_ref" text;--> statement-breakpoint
CREATE UNIQUE INDEX "web_subscription_payment" ON "web_subscription" USING btree ("payment_ref");