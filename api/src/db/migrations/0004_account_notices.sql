CREATE TABLE "account_notice" (
	"account_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_notice_account_id_kind_pk" PRIMARY KEY("account_id","kind")
);
--> statement-breakpoint
ALTER TABLE "account" ADD COLUMN "offers_opted_out_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "account_notice" ADD CONSTRAINT "account_notice_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;