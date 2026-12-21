CREATE TYPE "public"."billing_method" AS ENUM('card', 'pix');--> statement-breakpoint
ALTER TYPE "public"."store" ADD VALUE 'web';--> statement-breakpoint
CREATE TABLE "billing_notice" (
	"subscription_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_notice_subscription_id_kind_pk" PRIMARY KEY("subscription_id","kind")
);
--> statement-breakpoint
CREATE TABLE "web_payment" (
	"id" text PRIMARY KEY NOT NULL,
	"subscription_id" uuid NOT NULL,
	"product_id" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" text NOT NULL,
	"due_on" text NOT NULL,
	"paid_at" timestamp with time zone,
	"pay_url" text,
	"receipt_url" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "web_subscription" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid,
	"product_id" text NOT NULL,
	"next_product_id" text,
	"method" "billing_method" NOT NULL,
	"checkout_ref" text,
	"checkout_url" text,
	"provider_ref" text,
	"starts_after" timestamp with time zone,
	"paid_until" timestamp with time zone,
	"card_last_digits" text,
	"cancelled_at" timestamp with time zone,
	"provider_cancelled_at" timestamp with time zone,
	"refunded_at" timestamp with time zone,
	"last_synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "billing_notice" ADD CONSTRAINT "billing_notice_subscription_id_web_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."web_subscription"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web_payment" ADD CONSTRAINT "web_payment_subscription_id_web_subscription_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."web_subscription"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web_subscription" ADD CONSTRAINT "web_subscription_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "web_payment_subscription" ON "web_payment" USING btree ("subscription_id");--> statement-breakpoint
CREATE UNIQUE INDEX "web_subscription_checkout" ON "web_subscription" USING btree ("checkout_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "web_subscription_provider" ON "web_subscription" USING btree ("provider_ref");--> statement-breakpoint
CREATE INDEX "web_subscription_account" ON "web_subscription" USING btree ("account_id");